# MALFUTURE (formerly POSTFLESH) — Global Project Status & Decision Log

**Genre**: Cyberpunk Comic-Book / Graphic-Novel Real-Time Strategy (RTS)  
**Platform**: Zero-dependency Browser WebGL2 + ES Modules + Web Audio API  
**Core Fantasy**: Harvesting dangerous, self-replicating **Vitrix** crystal fields while building bases, managing power & silos, and fighting rival factions across toxic industrial valleys.

---

## Phase Progress

- [x] **Phase 0**: Workspace setup & FAL MCP check (`fal` returned `balance_exhausted`; pivoted to built-in `image-generator` per plan)
- [x] **Phase 1**: Research, Locked References & Design Bible (`STATUS.md`, `docs/RESEARCH.md`, `docs/DESIGN_BIBLE.md`, `docs/MOTION_SPEC.md`, `docs/references/`)
- [x] **Phase 2**: Core Foundation (`tools/serve.mjs`, `src/engine/math.js`, `src/assets/palette.js`, `src/game/config.js`) + 4 Parallel Builder Subagents
- [x] **Phase 3**: Droid Conversion + Headless Sim Verification (14/14 pass) + Live Browser QA + Round 1 Critic Loop
- [x] **Phase 4**: Round 2 Targeted Fixes + Round 3 Moebius Visual Overhaul & Deep 3-Tier RTS Tech Tree + Final Verification & Critic Sign-Off
- [x] **Phase 5**: Adaptive Custom Soundtrack Integration (`assets/music/*.mp3`, `src/engine/music.js`, HUD music controls, HTTP Range streaming in `tools/serve.mjs`)
- [x] **Phase 6**: 144×144 Theater Overhaul, Future Warfare Arsenal, Multi-Resource Salvage Alloy + Orbital Satellite Sweeps, Organic Blended Terrain, Ultra-Dense Interlocking Megacity, RimWorld/Factorio DAG Tech Tree, Cyberpunk Tactical OS HUD & Instant Dev Mode
- [x] **Phase 7**: ElevenLabs SFX v3 Studio Audio (72 clips at the time, 125 today: see Current Asset Inventory; 4-variation shuffle & anti-stacking), 3D Camera Spatialization (zoom + distance + yaw pan + air low-pass), Priority-First 9-Track Music Rotation & Logical Zero-Shift HUD
- [x] **Phase 8**: **MALFUTURE** Living Cyberpunk Megacity Overhaul, Destructible City & Deep 3D Craters, 10× Miniature Traffic & Multi-Altitude Skyways, Tactical Phosphor Radar, 3rd Faction (**Chitin Covenant**) + **90 Bespoke Faction 3D Models** (51 buildings + 39 non-humanoid units) & Live 3D Icon Baker, **12 Pre-Built Maps + Procedural Generator**, 6-Player Custom Skirmish Lobby & **Zero-Backend WebRTC P2P Multiplayer**, On-Ground Laser Construction & Returning Finite-Ammo Drone Swarms, **42-Track True-Shuffle OST + 30 ElevenLabs Robotic Vocoder Voice Lines** (67 tracks and 190 voice lines today: see Current Asset Inventory), Auto-Save/Resume + Navigation Guard, and Zero-Fidelity-Loss Performance Pass (`38/38` PASS, `60.0 FPS`)

---

## Locked Architecture & Conventions

- **Coordinate System**: Right-handed Y-up (`X` East, `Y` Up, `Z` South). `TILE_SIZE = 2.0`. Map = `192 × 192` tiles (`384 × 384` world units; expanded from `144 × 144` in Living Maps Phase 0–2b).
- **Camera**: ~48° pitch, 45° yaw, 34° FOV classic RTS perspective (`Q`/`E` ±20° yaw nudge, `R` reset, height `20..102`, `far = 480`).
- **Art Palette**:
  - Ink outlines: `#111318`
  - Terrain: Terracotta `#c4734d`, Concrete `#9c9b8f`, Asphalt `#4d5662`, Toxic Marsh `#2d5948`, Acid Seep `#72c85c`
  - Ironbloom Syndicate: Vermilion `#e25236`, Ochre `#e8b339`, Chalk `#dfd7c3`
  - Glassbone Collective: Electric Cobalt `#2b9bf0`, Acid Amber `#f5c438`, Dark Slate `#2b3646`
  - Viridian Vitrix: `#a8ff4a` / `#3ce86e` / `#0f8c54`
  - Voltaic Vitrix: `#c6ffff` / `#2cf6ff` / `#0c7da6`
- **No external dependencies**: Pure JS, GLSL ES 3.00, CSS3, HTML5, Web Audio API.

---

## Reference Registry

| ID | File | Purpose | Status |
|---|---|---|---|
| REF-U1 | `docs/references/ref_user_character.jpg` | User style ref: bold ink linework, ochre/vermilion/slate palette | Locked |
| REF-U2 | `docs/references/ref_user_rts_valley.jpg` | User style ref: 45° RTS industrial buildings, rovers, toxic green marsh | Locked |
| REF-U3 | `docs/references/ref_user_megacity.jpg` | User style ref: industrial megacity, neon screens, acid river | Locked |
| REF-G1 | `docs/references/ref_battlefield_crystals.png` | 45° RTS battlefield, refinery, harvester, Vitrix crystal fields & roots | Locked |
| REF-G2 | `docs/references/ref_units_sheet.png` | 6 unit silhouettes across both factions | Locked |
| REF-G3 | `docs/references/ref_buildings_sheet.png` | 9 building silhouettes on concrete pads | Locked |
| REF-G4 | `docs/references/ref_hud_vfx.png` | Right-hand comic sidebar HUD & crystal/combat VFX | Locked |
| REF-G5 | `docs/references/ref_droids_sheet.png` | Enforcer Droid, Purge Droid, and Droid Assembly robotic designs | Locked |

---

## Current Asset Inventory (Verified on Disk)

| Category | Path Pattern | Verified Count | Breakdown & Provenance / Licensing Notes |
|---|---|---:|---|
| **Music OST** | `assets/music/*.mp3`<br>`assets/music/stingers/*.mp3` | **75 + 8 + 21** | `49` ambient (incl. `24` beatless) + `23` battle + `3` cataclysm (`75` OST tracks, incl. `8` Phase 4 `#92` Suno `v6` theme-pack tracks) + `8` two-second Suno discovery stingers + `21` Phase 6 `#106` eight-second map-matched intro stingers; pinned by `tests/assetsAndUi.test.js`. Commercial release of Suno compositions requires an active paid plan with downloads inside the monthly allotment. |
| **Sound Effects (SFX)** | `assets/sfx/*.mp3` | **137** | Core ElevenLabs `eleven_text_to_sound_v3` cues + variations + Wave 1 (`11`) & Wave 2 SFX (`125` baseline) + Phase 4 (`#91`) `9` looping ambience beds (`amb_*.mp3`) & `3` environmental one-shots (`amb_oneshot_*.mp3`) generated with `eleven_text_to_sound_v2`; the `gantry_creak` and `far_siren` one-shots were removed after playtesting. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |
| **Faction Voice Lines** | `assets/sfx/voices/<faction>/*.mp3` | **190** | `32` tactical cues + `6` `_v2` takes × `5` factions (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`); pinned by `tests/assetsAndUi.test.js`. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |
| **Holo-Comms Portraits** | `assets/portraits/<faction>.webp`<br>`assets/portraits/<faction>.png` | **5 + 5** | One painted commander portrait per faction, drawn by `src/ui/holoPortrait.ts` as a transmitted holo feed. The 1024×1024 PNGs are source art kept in the repo but not copied into `dist/`; the game loads the 384×384 WebP derivatives (`cwebp -q 82`). Pinned by `tests/assetsAndUi.test.js`. |
| **Signage Posters** | `assets/posters/poster_*.png` | **8** | Phase 5 (`#98`) `256×256` PNG poster tiles generated via Nano Banana (`gemini-3.1-flash-image`) and wired into `HtmlSignageAtlas` (HTML-in-Canvas + Canvas2D fallback); pinned by `tests/assetsAndUi.test.js`. |

---

## Wave 7 Reference Sheet Registry & Provenance Log

Shared template: neutral `#7d828a` studio-grey background, 48° hero pitch (`45°` yaw, `34°` FOV), 3 elevations at uniform scale, 5 swatches derived from `src/assets/palette.ts`, and emissive/beacon call-outs. Night variants edit lighting only with fixed geometry.

Sheets are named `ref_w7_<family>_<day|night>.png`, one sheet per prop family, rather than `ref_<set>_<propId>.png` as #65 first proposed: each sheet shows every prop of its family on one template. One row per generated sheet (#65). The full prompt text of each sheet was not kept when the sheets were made; the prompt column holds the summary that was recorded, and the night sheet of each pair is a lighting-only edit of its day sheet.

**Approval:** approved by the owner on 4 December 2026: all 18 sheets, all nine families, day and night (#65).

| ID | Family | Sheet | Tool / Model id | Date | Prompt (summary as kept) |
|---|---|---|---|---|---|
| `W7-01-day` | Energy & Signal | `docs/references/ref_w7_energy_signal_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: substation yard, heliostat receiver tower, relay mast, wind turbine, battery bank, geothermal wellhead (daylit & cold-flood / red-beacon night lighting edit). Day lighting. |
| `W7-01-night` | Energy & Signal | `docs/references/ref_w7_energy_signal_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-01-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: substation yard, heliostat receiver tower, relay mast, wind turbine, battery bank, geothermal wellhead (daylit & cold-flood / red-beacon night lighting edit). Night lighting. |
| `W7-02-day` | Extraction & Process | `docs/references/ref_w7_extraction_process_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: refinery column cluster, spherical tank, pump house, pipeline straight/elbow/expansion loop, quarry crusher, conveyor run, mine headframe, outfall weir (day & flare/valve-lit night). Day lighting. |
| `W7-02-night` | Extraction & Process | `docs/references/ref_w7_extraction_process_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-02-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: refinery column cluster, spherical tank, pump house, pipeline straight/elbow/expansion loop, quarry crusher, conveyor run, mine headframe, outfall weir (day & flare/valve-lit night). Night lighting. |
| `W7-03-day` | Logistics & Waste | `docs/references/ref_w7_logistics_waste_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: gantry crane, container stack, magnet crane, scrap piles (S/M/L), crushed-car stack, landfill mound, drone charging pad (day & high-mast / pad-ring night). Day lighting. |
| `W7-03-night` | Logistics & Waste | `docs/references/ref_w7_logistics_waste_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-03-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: gantry crane, container stack, magnet crane, scrap piles (S/M/L), crushed-car stack, landfill mound, drone charging pad (day & high-mast / pad-ring night). Night lighting. |
| `W7-04-day` | Ruins & Megastructure | `docs/references/ref_w7_ruins_megastructure_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: megastructure rib, collapsed span, fallen deck slab, dam segment, dead billboard frame, sign boneyard heap, ruined wall corner, broken pylon (day & sparse surviving-strip night). Day lighting. |
| `W7-04-night` | Ruins & Megastructure | `docs/references/ref_w7_ruins_megastructure_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-04-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: megastructure rib, collapsed span, fallen deck slab, dam segment, dead billboard frame, sign boneyard heap, ruined wall corner, broken pylon (day & sparse surviving-strip night). Night lighting. |
| `W7-05-day` | Settlement | `docs/references/ref_w7_settlement_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: shanty huts (2 forms), market stall, string-light pole, frontier greenhouse tunnel, water collector, brazier, shrine gate (day & warm window / string-light night). Day lighting. |
| `W7-05-night` | Settlement | `docs/references/ref_w7_settlement_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-05-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: shanty huts (2 forms), market stall, string-light pole, frontier greenhouse tunnel, water collector, brazier, shrine gate (day & warm window / string-light night). Night lighting. |
| `W7-06-day` | Border & Security | `docs/references/ref_w7_border_security_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: wall segment, watchtower with searchlight, barrier arm, chevron post row, tank traps (day & searchlight/strobe night). Day lighting. |
| `W7-06-night` | Border & Security | `docs/references/ref_w7_border_security_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-06-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: wall segment, watchtower with searchlight, barrier arm, chevron post row, tank traps (day & searchlight/strobe night). Night lighting. |
| `W7-07-day` | Crossing Hardware | `docs/references/ref_w7_crossing_hardware_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: viaduct pier & deck, roofed tunnel portal, causeway culvert, interchange ramp, reflector posts (day & deck-lamp / portal-spill night). Day lighting. |
| `W7-07-night` | Crossing Hardware | `docs/references/ref_w7_crossing_hardware_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-07-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: viaduct pier & deck, roofed tunnel portal, causeway culvert, interchange ramp, reflector posts (day & deck-lamp / portal-spill night). Night lighting. |
| `W7-08-day` | Natural Variety | `docs/references/ref_w7_natural_variety_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: dead tree, stump cluster, boulder field, rock spire, reed bed, dry grass tuft, thorn scrub, marsh fungus (day & cool moonlight / bioluminescent night). Day lighting. |
| `W7-08-night` | Natural Variety | `docs/references/ref_w7_natural_variety_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-08-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: dead tree, stump cluster, boulder field, rock spire, reed bed, dry grass tuft, thorn scrub, marsh fungus (day & cool moonlight / bioluminescent night). Night lighting. |
| `W7-09-day` | Ground Clutter | `docs/references/ref_w7_ground_clutter_day.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: barrel cluster, tyre stack, cone row, cable spool, pallet stack, tarped cargo (day & barrel-fire / reflector night). Day lighting. |
| `W7-09-night` | Ground Clutter | `docs/references/ref_w7_ground_clutter_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Lighting-only edit of `W7-09-day` with fixed geometry: Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: barrel cluster, tyre stack, cone row, cable spool, pallet stack, tarped cargo (day & barrel-fire / reflector night). Night lighting. |
---

## Phase 4 Ambience SFX Provenance (`#91`, ElevenLabs `eleven_text_to_sound_v2`, 2026-12-04)

Settings: `prompt_influence: 0.6`, `loop: true` at `22s` for beds, `loop: false` at `2.5s–3.5s` for one-shots (`generations_count: 1`).

| ID | File | Kind | Prompt |
|---|---|---|---|
| `wind` | `assets/sfx/amb_wind.mp3` | 22s Loop Bed | Steady dry desert wind blowing across open flat wasteland dust and scrub grass, ambient field recording |
| `highway` | `assets/sfx/amb_highway.mp3` | 22s Loop Bed | Distant multi-lane hover highway traffic hum and far tire rumble at night, continuous ambient texture |
| `transformer` | `assets/sfx/amb_transformer.mp3` | 22s Loop Bed | Steady 60Hz electrical power substation transformer hum with faint high-voltage corona buzz |
| `flare` | `assets/sfx/amb_flare.mp3` | 22s Loop Bed | Continuous low-frequency industrial gas flare stack roar and rushing burner flame |
| `harbor` | `assets/sfx/amb_harbor.mp3` | 22s Loop Bed | Dark harbor water lapping against concrete seawall with distant idle dock crane electric motors |
| `pipeline` | `assets/sfx/amb_pipeline.mp3` | 22s Loop Bed | Steady subterranean industrial pump station mechanical throb and pressurized pipeline liquid flow |
| `neon_crowd` | `assets/sfx/amb_neon_crowd.mp3` | 22s Loop Bed | Electrical neon sign buzz mixed with very distant nocturnal urban street crowd murmur |
| `rain_metal` | `assets/sfx/amb_rain_metal.mp3` | 22s Loop Bed | Steady rainfall tapping and drumming evenly on corrugated sheet metal roofs |
| `geothermal` | `assets/sfx/amb_geothermal.mp3` | 22s Loop Bed | Deep continuous low-frequency geothermal steam vent rumble and pressurized earth hiss |
| `chime` | `assets/sfx/amb_oneshot_chime.mp3` | 3.0s One-Shot | Two-tone cyberpunk industrial district loudspeaker PA chime, clean crisp chime |
| `ship_horn` | `assets/sfx/amb_oneshot_ship_horn.mp3` | 3.5s One-Shot | Single deep distant cargo freighter foghorn blast across dark harbor water |
| `arc_pop` | `assets/sfx/amb_oneshot_arc_pop.mp3` | 2.5s One-Shot | Sharp high-voltage electrical arc snap and brief transformer spark pop |

Two more one-shots, `gantry_creak` (a 688 Hz groan with a 5 Hz tremolo) and `far_siren` (a 480 to 1300 Hz siren sweep pulsing at 10 Hz), were removed after playtesting. Both wobbled, and each nearby source replayed one every 9 to 23 s. The `wind`, `highway`, `flare`, `pipeline`, `neon_crowd` and `rain_metal` beds now play no one-shot.

Levels and loop seams were measured on the decoded files (48 kHz stereo), not listened to:

| Bed | File RMS | Trim to -22 dBFS | Peak after trim | Seam sample step / file's 99th-percentile step | Seam level step (50 ms windows) / file's 95th percentile |
|---|--:|--:|--:|--:|--:|
| `wind` | -23.5 dBFS | +1.5 dB | -5.5 dBFS | 0.12 | 0.02 / 6.72 dB |
| `highway` | -35.8 dBFS | +13.8 dB | -7.6 dBFS | 1.23 | 0.70 / 2.33 dB |
| `transformer` | -38.7 dBFS | +16.7 dB | -10.9 dBFS | 0.41 | 0.18 / 0.53 dB |
| `flare` | -9.9 dBFS | -12.1 dB | -11.8 dBFS | 0.74 | 1.34 / 3.94 dB |
| `harbor` | -24.4 dBFS | +2.4 dB | -2.8 dBFS | 0.29 | 1.43 / 2.44 dB |
| `pipeline` | -22.3 dBFS | +0.3 dB | -6.5 dBFS | 0.63 | 0.43 / 0.77 dB |
| `neon_crowd` | -25.7 dBFS | +3.7 dB | -6.2 dBFS | 0.28 | 0.13 / 1.23 dB |
| `rain_metal` | -18.8 dBFS | -3.2 dB | -2.7 dBFS | 0.19 | 4.34 / 5.74 dB |
| `geothermal` | -21.4 dBFS | -0.6 dB | -9.9 dBFS | 0.05 | 3.40 / 6.22 dB |

The engine folds the first 1.0 s of each bed into its last 1.0 s with an equal-power crossfade and loops from 1.0 s to the end. With a 0.25 s crossfade the seam's level step was above the file's 95th percentile on `transformer`, `harbor` (5.1 dB) and `pipeline`.

Decoded memory: a bed decodes to 8.45 MB (22 s, stereo, 32-bit float, 48 kHz), a one-shot to 0.95 to 1.34 MB. Each of the 21 presets names 8 of the 9 beds (9 on `blackout_megaplex` and `neon_undercity`, which add `rain_metal`) and can play all three one-shots, so a match holds about 68 MB of beds and 3.4 MB of one-shots once they have loaded. Loading per map therefore saves little today.

---

## Phase 4 Theme Music & Discovery Stingers Provenance (`#92`, Suno Platinum `v6` / `sounds-create`, 2026-12-04)

Shared style block, the start of every theme-track prompt: `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion`, then two pack-specific phrases and `clean mix`.

Suno returns two takes per generation. Each pair of rows below is the two takes of one generation, so the two rows carry the same full prompt (read back from each clip's metadata). Theme tracks used model `v6`; stingers used `sounds-create`, which records no model id. All clips were created on 2026-12-04.

| ID / Clip ID | File | Kind | Length | Full Suno style prompt |
|---|---|---|---|---|
| `theme-frontier-dust-pulse` (`864d502d-1fdc-4111-913f-6ded45a1bd38`) | `assets/music/theme-frontier-dust-pulse.mp3` | `ambient`, `v6` | 75.0 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, frontier wasteland slide guitar overtones, moody neon ambience, clean mix` |
| `theme-frontier-canyon-convoy` (`e8053826-4b3c-48e4-a25d-c3bc188f6295`) | `assets/music/theme-frontier-canyon-convoy.mp3` | `battle`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, frontier wasteland slide guitar overtones, moody neon ambience, clean mix` |
| `theme-blackout-neon-protocol` (`083b1f19-8ecf-45be-bd1d-ed9e3f08465d`) | `assets/music/theme-blackout-neon-protocol.mp3` | `ambient`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, driving darksynth arpeggio, blackout neon rain tension, clean mix` |
| `theme-blackout-darksynth` (`18de56ff-1d18-4187-8e79-6246e85c712a`) | `assets/music/theme-blackout-darksynth.mp3` | `battle`, `v6` | 74.6 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, driving darksynth arpeggio, blackout neon rain tension, clean mix` |
| `theme-sunken-harbor-tide` (`f8430782-6825-4a69-88e0-171f70353bfc`) | `assets/music/theme-sunken-harbor-tide.mp3` | `ambient`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, deep sonar echo, toxic acid harbor tide texture, clean mix` |
| `theme-sunken-toxic-drift` (`3994ab01-48ad-4576-a265-98925bdd01d4`) | `assets/music/theme-sunken-toxic-drift.mp3` | `beatless`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, deep sonar echo, toxic acid harbor tide texture, clean mix` |
| `theme-voltaic-spire-resonance` (`6921ab26-59de-4f05-8723-642e767ff370`) | `assets/music/theme-voltaic-spire-resonance.mp3` | `ambient`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, crystalline harmonic chime, voltaic smelter drive, clean mix` |
| `theme-foundry-smelter-drive` (`8747380e-9843-482c-a3c3-a28529607613`) | `assets/music/theme-foundry-smelter-drive.mp3` | `battle`, `v6` | 74.8 s | `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, crystalline harmonic chime, voltaic smelter drive, clean mix` |
| `toll-checkpoint` (`4e680c72-68dc-436f-9879-03290e5f7f0f`) | `assets/music/stingers/discover-toll-checkpoint.mp3` | Stinger | 3.2 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, glowing checkpoint toll gate chord swell, crisp metallic chime` |
| `cargo-harbor` (`ec42c498-7656-4d26-805d-b99a33606524`) | `assets/music/stingers/discover-cargo-harbor.mp3` | Stinger | 4.0 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, glowing checkpoint toll gate chord swell, crisp metallic chime` |
| `orbital-wreck` (`12991e04-dfe1-419e-b267-36493831f084`) | `assets/music/stingers/discover-orbital-wreck.mp3` | Stinger | 6.0 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, orbital wreck and geothermal flare sub bass brass swell` |
| `geothermal-flare` (`c11ae0c6-e6ac-416f-8bec-7242b013c65e`) | `assets/music/stingers/discover-geothermal-flare.mp3` | Stinger | 6.0 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, orbital wreck and geothermal flare sub bass brass swell` |
| `monorail-overpass` (`3b2d74b9-947f-43a5-99e8-f3fef958cd8e`) | `assets/music/stingers/discover-monorail-overpass.mp3` | Stinger | 4.0 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, monorail overpass and bio conservatory crystalline synth bell chord` |
| `bio-glade` (`c300b43d-e884-4d7b-b2be-a50adfc29c2b`) | `assets/music/stingers/discover-bio-glade.mp3` | Stinger | 4.8 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, monorail overpass and bio conservatory crystalline synth bell chord` |
| `tunnel-portal` (`99bf317c-04e6-4022-8721-0234cc65a3ec`) | `assets/music/stingers/discover-tunnel-portal.mp3` | Stinger | 5.0 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, subterranean sluice tunnel and grid substation voltage chime swell` |
| `grid-substation` (`94fca948-ffb2-4a27-8d0b-a1226dc310b8`) | `assets/music/stingers/discover-grid-substation.mp3` | Stinger | 5.6 s generated, 2.0 s shipped | `2-second dark cyberpunk industrial sci-fi synthesizer discovery sting, subterranean sluice tunnel and grid substation voltage chime swell` |

The stingers were prompted as two-second cues but came back 3.2 to 6.0 s long. Each file is cut to its first 2.0 s with a 0.4 s fade-out and re-encoded at 192 kbps CBR; nothing was generated again. A cue plays once per kind of tier-1 landmark per match, the first time one of that kind is explored.

## Phase 5 Signage Poster Art Provenance (`#98`, Nano Banana `gemini-3.1-flash-image`, 2026-12-04)

Shared technical target: `256×256` PNG sprites in `assets/posters/` converted via `sips`, Moebius ligne-claire sci-fi graphic design aesthetic matching MALFUTURE palette, high-contrast ink linework & dark framing for crisp world-space neon overlay.

| Poster ID | File Path | Signage Slot | Model / Date | Subject & Generation Prompt Summary |
|---|---|---|---|---|
| `ironbloom_corp` | `assets/posters/poster_ironbloom_corp.png` | `wide_faction` (slot 2, default / Ironbloom) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Industrial corporate propaganda poster for Ironbloom Forge Union: heavy geometric amber/orange monolith crane silhouette, bold orange-gold & charcoal industrial foundry poster composition. |
| `glassbone_grid` | `assets/posters/poster_glassbone_grid.png` | `sq_monument` (slot 8, + `wide_faction` Glassbone) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | High-tech stealth corporate ad for Glassbone Prism Corp: sleek faceted stealth obsidian prism & cyan laser optical grid lines on deep navy void. |
| `chitin_covenant` | `assets/posters/poster_chitin_covenant.png` | `wide_synth` (slot 3, + `wide_faction` Chitin) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Bioluminescent bio-synth billboard poster for Chitin Covenant: chitinous carapace spire emblem glowing emerald-green and violet-magenta with symbiotic spores. |
| `vitrix_hazard` | `assets/posters/poster_vitrix_hazard.png` | `sq_hazard` (slot 10) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | High-voltage industrial Vitrix hazard placard: geometric radiation/crystal warning triangle, diagonal yellow-black hazard chevrons, scorching crimson/amber reactor glow. |
| `noodle_bazaar` | `assets/posters/poster_noodle_bazaar.png` | `sq_bazaar` (slot 11) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Neo-Tokyo cyberpunk night-market noodle stall poster: steaming ramen bowl icon framed in hot magenta & warm amber neon tubes on dark midnight slate. |
| `salvage_depot` | `assets/posters/poster_salvage_depot.png` | `wide_fuel` (slot 29) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Frontier scrapyard salvage & refueling depot sign art: silhouette gantry crane hook over stacked steel drums and synth-diesel tanks in rust-orange and cyan. |
| `maglev_ringline` | `assets/posters/poster_maglev_ringline.png` | `wide_highway` (slot 16) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Brutalist metro transit authority poster: stylized maglev ring-line loop diagram, directional arrows, and sleek streamlined monorail nose in electric cyan & gold. |
| `blackout_sector` | `assets/posters/poster_blackout_sector.png` | `wide_portal` (slot 19) | `image-generator` / `gemini-3.1-flash-image` · `2026-12-04` | Dark industrial perimeter sector alert poster: fractured blast-gate aperture lit by cold violet arc discharges and crimson perimeter beacons against storm sky. |

## Phase 6 Map Intro Stingers Provenance (`#106`, Suno Platinum `sounds-create`, 2026-12-04)

Shared style block across all 21 one-shot stingers (matching `#92`): `Eight-second cinematic intro stinger, dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, clean mix`. Each generated with `loop: false` at the exact `bpm` of the map's ambient track in `SOUNDTRACK_CATALOG`.

**Key check.** The key column is the strongest key reading measured from each file: the pitch-class profile of the whole one-shot against the major and minor key profiles, with the peaks checked on a 10-cent grid. Each ambient track was measured the same way over its first 20 s: `neon-underpass`, `vitrix-nocturne`, `dust-orbit` and `ghost-frequency` C minor; `sublevel-haze` C (mode unclear); `rustbasin-drift` F minor; `voltaic-bloom` F major; `amber-relay` D major; `chrome-horizon` Eb major, its first 8 s centred on F; `slag-rain` the same three-flat scale with no single tonic (Eb major, C minor and G minor read within 0.07 of each other). A stinger counts as matching when its pitch-class profile correlates with its track's at 0.5 or more. The first set was generated from key labels that did not describe the tracks, and 16 of the 21 files failed that (-0.47 to 0.40); the five on C passed (0.50 to 0.73). The 16 were generated again against the measured keys, two takes each. Twelve maps got a matching take (0.55 to 0.95) and were replaced. For `fourway_overpass`, `grand_causeway`, `slag_delta` and `sunken_harbor` no new take reached 0.25 (their first files scored -0.31, 0.28, 0.34 and 0.21): seven of the eight takes came back in D major, a semitone under Eb. One D take per map was shifted up a semitone with its tempo kept (resampled, then time-stretched back) and encoded again. All four now read Eb major: `grand_causeway` matches at 0.61, and `fourway_overpass` (0.47), `sunken_harbor` (0.44) and `slag_delta` (0.39) are on a tonic their track reads in but under the 0.5 line. Mode is not part of the claim: most of these one-shots read major, or carry no clear third, over minor tracks.

| Map ID / Clip ID | File | Tempo / Key / Duration | Model / Date | Prompt Suffix |
|---|---|---|---|---|
| `rustbasin` (`6eac3976-1618-4e9e-8e13-f0af8503fbbf`) | `assets/music/stingers/intro-rustbasin.mp3` | 96 BPM · F · 8.41s | `sounds-create` · `2026-12-04` | frontier wasteland slide guitar shimmer, rising swell into deep gantry impact hit at midpoint |
| `bridgehead` (`e5a468e2-d814-4b48-9c39-6a5b333ad479`) | `assets/music/stingers/intro-bridgehead.mp3` | 76 BPM · C · 6.00s | `sounds-create` · `2026-12-04` | neon underpass darksynth tension swell into crisp sub-bass title impact hit |
| `caldera` (`16170987-04a5-4ef3-bfe2-fa2c807f6bfb`) | `assets/music/stingers/intro-caldera.mp3` | 106 BPM · F · 5.09s | `sounds-create` · `2026-12-04` | voltaic reactor harmonic chime swell into charged plasma impact hit |
| `triad_foundry` (`7ccfeb49-9955-4419-8044-56025f0be18d`) | `assets/music/stingers/intro-triad_foundry.mp3` | 90 BPM · C · 4.81s | `sounds-create` · `2026-12-04` | heavy smelter foundry steam swell into metallic anvil chord hit |
| `hex_crossing` (`fe25b569-de4f-49ed-8203-e17fa6b040d9`) | `assets/music/stingers/intro-hex_crossing.mp3` | 94 BPM · D · 5.21s | `sounds-create` · `2026-12-04` | cyber highway nexus arpeggio swell into crisp glass-steel title hit |
| `slag_delta` (`5e33f1b9-26dd-42cd-9fd8-5ca48b08295c`) | `assets/music/stingers/intro-slag_delta.mp3` | 86 BPM · Eb · 4.40s | `sounds-create` · `2026-12-04` · shifted +1 semitone | toxic acid delta sonar ping swell into hollow industrial title hit |
| `quadrant_megaplex` (`c43482f5-99a4-4657-9802-98a6e588afda`) | `assets/music/stingers/intro-quadrant_megaplex.mp3` | 76 BPM · C · 7.92s | `sounds-create` · `2026-12-04` | rain-slick megacity neon arpeggio swell into crisp glass-sub title impact hit |
| `fourway_overpass` (`dec69326-b4ff-43c9-b15f-3467edccc1b2`) | `assets/music/stingers/intro-fourway_overpass.mp3` | 88 BPM · Eb · 5.96s | `sounds-create` · `2026-12-04` · shifted +1 semitone | chrome highway overpass turbine swell into tight kinetic synth title impact hit |
| `vitrix_basin` (`8b6d6d80-b9e2-417e-84a2-ee83b9502530`) | `assets/music/stingers/intro-vitrix_basin.mp3` | 80 BPM · Cm · 6.81s | `sounds-create` · `2026-12-04` | glowing crystal basin resonance swell into deep obsidian bass title impact hit |
| `six_sector_ring` (`cf24a9fb-e9cc-453f-a587-450eb5bba931`) | `assets/music/stingers/intro-six_sector_ring.mp3` | 74 BPM · C · 5.01s | `sounds-create` · `2026-12-04` | high-altitude orbital ring shimmer swell into wide sub-bass horizon hit |
| `spire_citadel_hex` (`f8c461a8-7201-45dc-a32f-36e15404bf0b`) | `assets/music/stingers/intro-spire_citadel_hex.mp3` | 78 BPM · Cm · 7.57s | `sounds-create` · `2026-12-04` | dark monolith citadel harmonic swell into resonant crystalline cathedral hit |
| `grand_causeway` (`009fcf0d-6949-467d-8434-9a8d469fd984`) | `assets/music/stingers/intro-grand_causeway.mp3` | 86 BPM · Eb · 5.53s | `sounds-create` · `2026-12-04` · shifted +1 semitone | grand oceanic viaduct brass swell into sweeping titanium chord impact hit |
| `orbital_graveyard` (`f8f2d417-16e3-41d9-871d-0912827407df`) | `assets/music/stingers/intro-orbital_graveyard.mp3` | 74 BPM · C · 6.01s | `sounds-create` · `2026-12-04` | orbital hulk wreckage somber synth swell into hollow deep-space metal impact hit |
| `maglev_ringline` (`7bb12e36-049c-49b2-a9f7-c2b55346d3dd`) | `assets/music/stingers/intro-maglev_ringline.mp3` | 76 BPM · C · 5.20s | `sounds-create` · `2026-12-04` | high-speed maglev transit turbine whoosh swell into sleek neon chord hit |
| `shattered_causeway` (`a6096e67-92a3-4b3f-8e29-0cfaa6b5e1bd`) | `assets/music/stingers/intro-shattered_causeway.mp3` | 88 BPM · Eb · 5.93s | `sounds-create` · `2026-12-04` | fractured coastal bridge wind and wave synth swell into heavy structural chord hit |
| `resonator_spire` (`0ea2b3b0-d2dc-429e-b7e5-997c395a0ca0`) | `assets/music/stingers/intro-resonator_spire.mp3` | 78 BPM · Cm · 5.13s | `sounds-create` · `2026-12-04` | monolith harmonic spire crystal overtone swell into massive resonant bell hit |
| `blackout_megaplex` (`e9004c6e-1d1d-4529-adf0-33bb07b4cb3d`) | `assets/music/stingers/intro-blackout_megaplex.mp3` | 80 BPM · C · 6.40s | `sounds-create` · `2026-12-04` | blackout power-grid breaker charge swell into heavy darksynth bass drop hit |
| `sunken_harbor` (`7a6ee3ce-a3ce-4fbb-8c87-33964af10db8`) | `assets/music/stingers/intro-sunken_harbor.mp3` | 86 BPM · Eb · 5.16s | `sounds-create` · `2026-12-04` · shifted +1 semitone | deep sonar beacon echo swell into flooded harbor brass impact hit |
| `terrace_mesa` (`f76e156f-f280-4839-8eb4-88e711c6aff4`) | `assets/music/stingers/intro-terrace_mesa.mp3` | 74 BPM · C · 6.01s | `sounds-create` · `2026-12-04` | red canyon mesa wind drone swell into dusty slide guitar and drum hit |
| `neon_undercity` (`df243874-7d90-4d92-9b54-35637657027e`) | `assets/music/stingers/intro-neon_undercity.mp3` | 76 BPM · C · 6.80s | `sounds-create` · `2026-12-04` | subterranean neon transit tunnel pulse swell into damp alley synth impact hit |
| `nomad_badlands` (`3b347d69-5ace-4200-8882-4dbcf0021a6e`) | `assets/music/stingers/intro-nomad_badlands.mp3` | 96 BPM · F · 5.93s | `sounds-create` · `2026-12-04` | desert convoy turbine dust swell into punchy nomad percussion and bass hit |

---

## Round Log

### Round 1 — Baseline & Specialist Critics
- **Headless Sim (`node tools/verify-sim.mjs`)**: 14 passed, 0 failed.
- **Browser Telemetry**: `60.0 FPS`, `0.80ms renderMs`, `155 drawCalls`, `1001 crystalInstances`, `hasFloatRT1: true`, 0 console/page errors.
- **Visual & Style Critic (4.5/10)**:
  - HIGH-1: `crystalSim.js` `rootTexData` packed RGB color instead of semantic `(viridian, voltaic, moisture)` weights expected by `TERRAIN_CEL_FS` → clipped white-cyan ground glow + dark/black crystals in Fog + green hex coaster base.
  - HIGH-2: `M.greenGlow` (`#a8ff4a` at `emissive: 1.35`) clamped to canary yellow in `RGBA8` RT0/RT2.
  - HIGH-3: Per-tile random `concreteLight`/`dirtDark` created blocky 2m checkerboard terrain.
  - HIGH-4: Overhead sun (`57°`) + `computeComicLighting` `midBand` prevented ground shadows from entering dark cel/hatching band.
  - HIGH-5: Enforcer/Purge Droids & Harvester too small/dark at 45° RTS height `38`.
  - HIGH-6: `buildDroidBay` side buttresses detached from sloped prism walls; missing assembly arm.
  - HIGH-7: Enemy HP bars & corrosion rings rendered through black unexplored Fog of War.
  - MED-8..12: Giant yellow Refinery hopper, uniform red Harvester, mipmapped hatching at RTS height, power bar zero green at `40/35`, flat SVG cards, thin Yard gantry braces.
- **Gameplay, Motion & Performance Critic (4.5/10)**:
  - HIGH-1: `input.js` `_handleLeftDown` returned early in `placement`/special modes without setting `_leftDown = true`, breaking left-click placement confirmation & special cursors.
  - HIGH-2: Fog of War leaks in `hud.js`, `renderer.js`, and `MESH_CEL_FS`.
  - HIGH-3: Missing `prevX/prevZ/prevYaw` snapshots (20 Hz stutter), `buildAnim` vs `buildProgress` mismatch, `hitFlash` unset, `under_attack` vs `attack` alert styling, `voltaic_burst`/`harvest_spark` audio mismatch, `attacker.kills` unset.
  - MED-4..9: AI early ~25s solo Scout rush, `y=0` raycast offset on `y=2` plateaus, `KeyA`/`KeyS` panning lock, Harvester Refinery dock offset & overflow alert, Power Meter color range & Cancel button tab lock, dirty-flag optimization for `FogOfWar`/`CrystalSim`/minimap/squad-chips.

### Round 2 & Round 3 — Moebius Overhaul, 3-Tier RTS Tech Tree & Final Sign-Off
- **Round 2 Fixes (`3f5cfe9`)**: Resolved every Round 1 Visual & Gameplay High/Medium defect (`verify-sim.mjs` 14/14 pass).
- **Round 3 Overhaul**:
  - **Moebius / Ligne-Claire Visuals**: Added `panelInkTex` (512×512 metal panel seams, concrete/stone fractures, water ripples, brush texture), triplanar mesh ink lines, luminous animated chartreuse/mint acid-green river water, organic terracotta & cliff strata, atmospheric mint depth haze, hardware-instanced lush environment props (`treeCluster`, `bushMoss`, `megaTower`, `neonSign`, `pipeBridge`, `rockCrag`), and weathered chalk-white Bulk Harvester cab.
  - **Deep 3-Tier RTS Tech Tree**: Expanded to 14 structures (`yard` + 13 buildable), 10 units (`droid`, `rocket`, `engineer`, `purge`, `harvester`, `scout`, `flamer`, `tank`, `siege`, flying `gunship`), 6 research upgrades (`RESEARCH` tab), 2 Commander Powers (`Recon Sweep [V]`, `Catalyst Strike [C]`), Veterancy ranks, Stances (`AGG`/`GRD`/`HLD`), Patrol, Shift-waypoints, Sapper capture, Repair Depot auto-heal, Building Power toggle, and Interactive Tech Tree modal (`TECH [T]`).
- **Final Verification**:
  - `node tools/verify-sim.mjs`: **22 passed, 0 failed**.
  - Live Browser (`agent-browser --session postflesh`): **59.98 FPS**, **0.5–0.7ms renderMs**, **61–67 drawCalls**, `hasFloatRT1: true`, **0 console/page errors**.
  - Final Visual & Style Critic: **8.2 / 10 — PASS**.
  - Final Gameplay, Tech Tree & Performance Critic: **8 / 10 — PASS**.
  - Post-critic polish applied: fixed Gunship hover `wy`/ground shadow alignment, added Fog-of-War popup culling and explored-building picking guard, added inked highway/bridge deck seams & lane markings, and synced powered-off Silo storage handling.

### Phase 5 — Adaptive Soundtrack & HTTP Range Streaming
- **Custom Tracks Integrated (`assets/music/*.mp3`)**: Transcoded 9 custom `.wav` compositions (`Rustbasin Drift`, `Causeway Neon`, `Voltaic Bloom`, `Scrapyard Siege`, `Chasm Crossfire`, `Chain Detonation`, `Ironbloom Foundry`, `Blast-Plate Advance`, `Glassbone Resonance`) to 192 kbps MP3; pre-wired `prism-overdrive` slot (`available: false`, falling back to active map battle theme until `Prism Overdrive.wav` is supplied).
- **Server (`tools/serve.mjs`)**: Added audio MIME types (`.mp3`, `.wav`, `.ogg`, `.m4a`) and HTTP `Range` (`206 Partial Content`) streaming.
- **Music Engine & HUD (`src/engine/music.js`, `src/main.js`, `src/ui/hud.js`, `src/ui/dialogs.js`, `src/game/input.js`)**: Dual-deck equal-power crossfading, menu faction previews, calm/battle hysteresis triggered by combat cues, `MUS [N]` mute button, mode badge (`MENU`/`CALM`/`BATTLE`), track title pill, and `⏭` skip button.
- **Verification**: `verify-sim.mjs` **22/22 PASS**, HTTP `200`/`206` verified, live Chromium verified menu/ambient/battle/next-track/mute at **60 FPS** with **0 console/page errors**.

---

### Phase 6 — 144×144 Megacity Theater, Future Warfare, Organic Terrain & Cyberpunk Tactical OS HUD
- **Futuristic Tech Tree & Swarms (`src/game/config.js`, `src/game/simulation.js`, `src/game/ai.js`, `src/assets/models.js`, `src/engine/renderer.js`)**:
  - Expanded to 18 buildings, 13 units, 9 research upgrades (`upg_sat_optics`, `upg_ai_telemetry`, `upg_swarm_ai`), and 3 Commander Powers (`[X] EMP Shockwave`, `[V] Recon Sweep`, `[C] Catalyst Strike`).
  - **Swarm Hive & Hive Carrier**: Salvos of 8–12 swarm clusters × 16 orbiting micro-drones per cluster (128–192+ visible darting drones with halo FX), countered by **Aegis EMP Pylon**, **Aegis Disruptor**, and `[X] EMP Shockwave`.
  - **Maglev Rail-Tank**: Hovering hypersonic kinetic railgun tank piercing heavy armor and triggering Voltaic blasts.
- **Large Theater, Salvage Alloy Economy & Orbital Satellite Pass (`src/engine/math.js`, `src/game/mapGen.js`, `src/game/simulation.js`)**:
  - Expanded maps to `144×144` (`288×288` world units) with dual resources (**Vitrix** credits + **Salvage Alloy** from Yard orbital tether `+2.5/s`, **Alloy Smelters** `+4.5/s`, 6 neutral capturable **Salvage Relays** `+8.0/s`, and wreckage recovery) plus periodic **Orbital Satellite** 3-lane fog sweeps.
- **Organic Blended Terrain, Varied Vitrix Outcrops & Ultra-Dense Megacity (`src/game/mapGen.js`, `src/engine/renderer.js`, `src/engine/shaders.js`, `src/assets/models.js`)**:
  - Added smooth non-cliff vertex normals, 3×3-blurred `biomeTex` splat texture, and domain-warped shader blending in `TERRAIN_CEL_FS` with raised terrain Sobel thresholds — eliminating square tile edges and zig-zag outlines while restricting the cyan grid to cursor placement mode only.
  - Replaced Vitrix pedestals with terrain-embedded multi-hued asymmetrical rock strata & ore seams.
  - Added 3 compound megastructures (`megaplexBlock`, `skylineCitadel`, `urbanCanopyBlock`) across 19 hardware-instanced prop types (~2,200 props/map with 4-tile tactical avenues).
- **Cyberpunk Tactical OS HUD, Node-Graph Tech Tree, Settings, Audio & Controls (`index.html`, `styles/hud.css`, `src/ui/dialogs.js`, `src/ui/hud.js`, `src/engine/music.js`, `src/engine/audio.js`, `src/game/input.js`, `src/main.js`)**:
  - Redesigned HUD into dark-obsidian translucent glass with zero overlap at `1280×720`, hover/focus `<aside popover="hint">` build info cards, full Menu & In-Game Settings (`masterVol`, `sfxVol`, `musicVol` defaulting to `50%`, Graphics Quality / Outlines / Shadows / Bloom, `Dev Mode` for `$0` instant build while still gating on normal Tech Tree prerequisites), `Space` pause toggle (with automatic in-match music muting & pause banner), and an interactive RimWorld/Factorio-style 29-node SVG Bezier DAG Tech Tree (`TECH [T]`) with dependency tracing and direct build/research actions.
- **Verification**:
  - `node --check` + `node tools/verify-sim.mjs`: **25 passed, 0 failed**.
  - Live headless Chromium (`agent-browser --session postflesh`, `1280×720`): **60.0 FPS**, **0.6–0.8ms renderMs**, **93 drawCalls**, `hasFloatRT1: true`, **0 console/page errors**.

### Phase 7 — Studio SFX Varieties, 3D Spatial Audio, Full Soundtrack Rotation & Zero-Shift HUD
- **ElevenLabs SFX v3 Studio Library (`assets/sfx/*.mp3`, 72 files in Phase 7; 125 today, see Current Asset Inventory)**:
  - Generated 24 core sound effects via ElevenLabs `eleven_text_to_sound_v3`, plus 3 extra variations each for 16 frequent UI, harvesting, weapon, and explosion cues (48 additional files = 72 `.mp3` clips total at the time, all 25.9–46.4 KB).
- **Audio Engine Overhaul (`src/engine/audio.js`)**:
  - Preloads & decodes all 72 `.mp3` buffers of the time (125 today) with procedural synthesis fallback while loading/headless.
  - Added no-repeat variant shuffling (`_pickVariant`), per-SFX concurrency caps (`harvest: maxConcurrent = 1` with `0.35s` post-end quiet gap; UI/commander cues `1`; combat/explosions `2`), and a global `12`-voice cap (`_canPlayVoice`) so SFX never loop or stack awkwardly.
  - Added true 3D camera spatialization (`_spatialParams` + `_routeGain`): responds to camera zoom height (`22..72`), horizontal distance from center-screen focus with strict offscreen culling (`harvest` beyond `36` units), camera-yaw stereo panning, and distance low-pass air absorption (`14500 Hz -> 1600 Hz`).
- **Priority-First Full Soundtrack Rotation (`src/engine/music.js`)**:
  - `_resolvePool()` prioritizes active map and faction tracks first, then cycles cleanly through all remaining same-mood and complementary-mood available tracks across the 9-track catalog (both on auto-advance and `⏭`).
- **Logical HUD Clustering & Zero Layout Shift (`index.html`, `src/ui/hud.js`, `styles/hud.css`)**:
  - Grouped simulation time controls (`#match-clock`, `#btn-pause`, `#btn-speed`) inside `#tactical-strip`, separated the Audio Pod (`#music-pill`: badge, track title, `⏭`, `#btn-music`, `#btn-mute`) from the System Pod (`#btn-settings`, `#btn-help`, `#btn-menu`), and docked `#btn-tech` (`TECH TREE [T]`) inside `#command-sidebar` above the Build/Research tabs.
  - Replaced text-swapping labels on toggle buttons with fixed-size SVG icon buttons (`.hud-icon-btn`, `.hud-speed-btn`, `.hud-menu-btn`) and fixed widths on `#music-mode-badge` (`52px`) and `#music-title` (`118px`).
- **Verification**:
  - `node --check` + `node tools/verify-sim.mjs`: **25 passed, 0 failed**.
  - Live Chromium (`1280×720`): `72/72` decoded SFX buffers across `24/24` keys, 0 consecutive variant repeats across 40 picks, back-to-back `harvest` stacking blocked, 3D zoom/distance/pan/air-filter attenuation verified, 9-track priority-first rotation verified, `0px` HUD layout shift across all toggles, `0` zone overlaps, and `0` console/page errors.

### Phase 8 — MALFUTURE Living Megacity, 3-Faction 3D Overhaul, 6P Maps, WebRTC P2P Multiplayer, Studio Audio & Performance Pass
- **Living Destructible Cyberpunk Megacity (`src/game/mapGen.js`, `src/game/pathfinding.js`, `src/game/simulation.js`, `src/engine/shaders.js`, `src/engine/renderer.js`)**:
  - Dense curb-hugging city blocks (`3,594–4,053` props across all 32 static prop types, zero 6×6 vacant city blocks) + tightened 2–3 tile Blade-Runner dark charcoal wet-asphalt streets with subtle concrete curbs, thin muted-amber centerlines, and clean intersections.
  - **Destructible City Buildings, Deep Sculpted 3D Craters & Persistent Rubble/Wreckage**: Solid urban buildings block `pathfinder.propGrid`, accept force-fire demolition (`G` / Right-Click), collapse into persistent instanced `debris.rubbleMound` / `debris.unitWreck` + deep sculpted 3D blast craters (with radial cracks, upturned rim & slag core), unlock `map.buildGrid` for expansion, and auto-clear + `flattenCraterArea` on construction.
  - **10× Miniature Living Traffic**: `720` tiny flying hover-cars across 3 altitude skyway tiers (`y = 1.6..8.6`) with slim Blade-Runner light trails, `680` two-way lane-offset miniature ground cars with O(1) unit yielding, and `480` strolling/panicking sidewalk commuters (`0.0685 ms/tick`).
  - **Tactical Phosphor Radar & Alert Pings**: Procedural single-radius clockwise phosphor sweep wedge + dashed/solid range rings + compass ticks + enemy contact ping blips on both 3D ground and minimap, plus `sim.alertPings` (`[B]` Jump-to-Alert; `Space` reserved strictly for Pause/Unpause).
- **3 Factions, 90 Bespoke 3D Models & Live 3D Icon Baker (`src/assets/factionBuildings.js`, `src/assets/factionUnits.js`, `src/assets/models.js`, `src/engine/renderer.js`)**:
  - Added 3rd playable faction **Chitin Covenant** (`#c842ff` / `#9eff38`, Vitrix immunity, `+6 HP/s` crystal regeneration with `bio_spark`, `0.85×` cost / `1.28×` build / `1.25×` harvest) with distinct bio-swarm AI.
  - Authored **51 faction-unique buildings** (`17 × 3`) and **39 non-humanoid future-warfare faction units** (`13 × 3`: Ironbloom quadruped K-9 / Cyberdyne T-1 / HK-Tanks, Glassbone stealth hover-blades / DARPA striders / arcologies, Chitin mantis stalkers / brood carriers / bio-titans) with pivot-local part animation and a live WebGL2 `96×96` **3D Cel-Shaded Isometric Icon Baker** (`bakeFactionIcons`).
- **On-Ground Construction, Growing Base Influence & Returning Drone Swarms (`src/game/config.js`, `src/game/simulation.js`, `src/engine/shaders.js`, `src/engine/renderer.js`, `src/ui/hud.js`)**:
  - Place-foundation-first on-ground construction (`0 -> 1.0`, faction-themed holographic laser scaffolding + scan plane + `BUILDING %` bar + `cancelConstruction` 75% refund).
  - Unified GPU `uInfluenceTex` outer-perimeter **Base Influence Frontier** (per-building `influenceRadius` + captured Salvage Relays `SALVAGE_INFLUENCE_RADIUS = 10`) with Ghost Expansion Ring and exact placement failure reasons.
  - Finite regenerating returning Drone Swarms (`swarmer: 120`, `hive: 80`, `outbound -> attacking [22–35% attrition] -> returning -> redock`, lost-only regen, `DRONES X/Y` micro-bars).
- **12 Pre-Built Maps + Procedural Generator, 6P Lobby, Auto-Save & Zero-Backend WebRTC P2P (`src/game/mapGen.js`, `src/net/p2p.js`, `src/net/netSync.js`, `src/ui/dialogs.js`, `src/game/input.js`, `src/main.js`)**:
  - Expanded to **12 pre-built maps** (`3×2P`, `3×3P`, `3×4P`, `3×6P`) + **Procedural Map Generator** (`2/3/4/6P`, 4 themes, resource/urban/water sliders, `< 3 ms` `previewOnly: true` lobby preview), full 2–6 player alliances & shared vision.
  - Added **Zero-Backend WebRTC P2P Multiplayer** (`MALF-XXXX` room codes, triple-layer WebTorrent WSS + `BroadcastChannel` + manual SDP tokens, Host-Star 12 Hz snapshots, 16 validated commands, `?join=` deep-links, lobby & in-game chat, mid-match AI takeover).
  - Added automatic `localStorage` match Auto-Save & Instant Resume (`malfuture_autosave_v1`), Chrome horizontal-swipe & `beforeunload`/`popstate` navigation guards, and macOS stuck-WASD Meta/blur input fix.
- **Audio & Music Suite (`assets/music/*.mp3`, `assets/sfx/voices/*/*.mp3`, `src/engine/music.js`, `src/engine/audio.js`)**:
  - **42-Track OST** (28 ambient including 13 pure beatless + 14 battle) with true Fisher-Yates shuffle and cross-reload `malfuture_music_recent_v1` anti-repeat memory.
  - **30 ElevenLabs Faction Voice Lines** (10 tactical cues × 3 factions at the time; 190 lines over 5 factions today) processed through a **3-level per-faction Robotic Vocoder DSP chain** alongside **72 ElevenLabs SFX v3 variations** (125 today) and faction-tuned acoustic profiles.
- **Zero-Fidelity-Loss Performance Pass & Verification (`38/38` PASS, 0 Console/Page/WebGL Errors)**:
  - `node --check` across all `src/**/*.js` + `tools/verify-sim.mjs` and `node tools/verify-sim.mjs`: **38 passed, 0 failed**.
  - Live headless Chromium (`1280×720`): verified `MALFUTURE` solo/MP lobby (`overflowY: 0`), 3-faction baked 3D icons (`16/16` each), Auto-Save -> Reload -> Resume, and live 2-tab WebRTC P2P match (`Host localTeam=0` <-> `Guest localTeam=1`, `1ms` RTT, live command + snapshot sync, 0 errors).

| 180-Frame Heavy 6P Battle Metric (`six_sector_ring`) | Baseline (`#53`) | After Optimizations | Delta |
|---|---:|---:|---:|
| **Avg / Min FPS** | `60.00 / 59.52` | **`60.00 / 59.52`** | Locked 60 FPS |
| **Rendered Triangles (Avg / Peak)** | `8.49M / 8.73M` | **`2.96M / 2.99M`** (`1.55M` normal) | **-65.1% / -65.8%** |
| **`sim.step` (Avg / Max Spike)** | `2.232 / 11.300 ms` | **`0.937 / 3.400 ms`** | **-58.0% / -69.9%** |
| **Crystal Sim + Cleanup (ms/tick)** | `1.152 ms` | **`0.217 ms`** | **-81.2%** |
| **`_updateUnits` (ms/tick)** | `0.702 ms` | **`0.288 ms`** | **-59.0%** |
| **FX Vertices (Avg / Peak)** | `16,667 / 30,284` | **`9,886 / 12,456`** | **-40.7% / -58.9%** |
| **JS Heap Size** | `93.6 MB` | **`65.4 MB`** | **-30.1%** |
| **Lobby Procedural Preview** | `22.1 ms` (`35.6 ms` w/ mesh) | **`2.45 ms`** (`previewOnly`) | **-88.9%** |

### Living Maps Phase 4 — Light, Ground, Haze, Ambience and the Traced Bounce (`#82`–`#92`, `#113`)
- **Ground layers (`src/engine/render/groundLayers.ts`, `terrainPass.ts`, `terrainCel.frag`)**: a `384×384` RGBA8 baked light map (`#82`, 576 KB), a `384×384` RGBA8 decal id/parameter texture and a `256×256` RGBA8 procedural decal atlas (`#83`, 832 KB; decal ids `10..15` are reserved for road paint), and a `384×384` RG8 height field for the traced bounce (`#113`, 288 KB). The four textures take 1,736,704 bytes (1.66 MB).
- **Light map weight**: in `terrainCel.frag` the map tints the ground through its albedo and sends 7% to the emissive buffer, both weighted by `mix(0.03, BAKED_NIGHT_GAIN, uWeatherNight)` with `BAKED_NIGHT_GAIN = 0.5`; the traced bounce in `rtGi.frag` gathers it at `0.25 * mix(0.05, 1.0, uWeatherNight)`. At full weight 19 of 269 night review shots ran 1.60× to 1.79× master's mean luminance; at 0.5 the worst is 1.56×.
- **Exposure against master** (all 21 presets, every fixed pose, `1280×720`, one map per capture call): night (`--tod 0.85`) 269 shots, luminance ratio 1.01 / 1.21 / 1.56 (min / median / max), white pixels at most +0.11 points; day (`--tod 0.5`) 269 shots, 0.59 / 1.02 / 1.15, white at most +0.02 points. The 22 day shots under 0.9× are all `night_overview`: on master the sky mask also caught distant ground at full zoom-out (depth saturates at 160 units) and washed it in haze colour; the haze now covers only pixels nothing drew.
- **Sky haze on screen**: with the haze term off for one capture, no ground pixel changes on any pose of `rustbasin` or `sunken_harbor`; the off-map corners of `spawn_1` change from `[15, 17, 22]` to `[99, 76, 61]` (`rustbasin`) and `[49, 66, 78]` (`sunken_harbor`) by day, and stay near the void colour at night. Before and after on `night_overview` by day (master against this branch, top sixth of the frame, all 21 presets): mean luminance 101 to 131 on master, 62 to 100 here, and the channel standard deviation is equal or higher on every preset, so the distant city is no longer washed out. At night the top band is 5 to 14 levels brighter here, from the light map.

- **`#113` traced bounce: measured result.** `rtGi.frag` marches 6 rays of 5 steps per half-resolution pixel against the `384×384` RG8 height field and gathers the baked light map, plus 4×3 local screen-space taps for dynamic emitters. The `rayTracing` settings key, the `allowRtGi` relief flag and the two labels are unchanged.
  - **Method.** Headless Chrome, `1280×720`, Apple M2 Max through ANGLE Metal, `--tod 0.85`, every fixed pose on all 21 presets (269 poses), PerfGovernor held at level 0 (`perfGovernorEnabled: false`, level read back as 0 on every pose). GPU time comes from `EXT_disjoint_timer_query_webgl2` `TIME_ELAPSED` queries, alternating frame by frame between the whole frame and the GI draw alone (60 frames per mode per pose, disjoint results dropped). `gl.finish()` does not wait for the GPU in this setup and a repeated-draw loop is collapsed by the GPU, so neither was used. Headless Chrome delivered frames every 33.3 ms in every mode, including with the pass off and on `master`, while an empty page ran at 16.7 ms; the delivered rate therefore does not resolve the rule, and the GPU and CPU times per frame are given instead.
  - **Frames.** With the traced pass on, the GPU frame time is under 16.7 ms in 99.96% of 8,070 frames (median 6.37 ms, p95 9.59 ms, p99 12.74 ms, max 18.11 ms). The heaviest poses are the `night_overview` shots (median 9.4 to 10.5 ms). CPU time in the frame callback is under 16.7 ms in every frame (median 1.8 ms, p95 2.4 ms).
  - **Pass cost against the old pass.** On the 72 poses of `rustbasin`, `triad_foundry`, `blackout_megaplex`, `sunken_harbor`, `terrace_mesa` and `nomad_badlands`, run the same way on `master`: master's 40-tap pass has a median of 1.741 ms, the traced pass 1.182 ms (0.68×). Per pose the ratio has a median of 0.61 and a maximum of 1.20; no pose is over 2×. Whole-frame GPU time on those poses with the pass on: `master` median 4.25 ms (99.86% under 16.7 ms), this branch 6.50 ms (99.95%); with the pass off, 1.83 ms and 4.81 ms, so the rest of Phase 4 adds about 3 ms per frame.
  - **Screenshot pairs** (old gather path forced through `uHasHeightField = 0` against the traced path, same build, `night_overview`, `outskirts_0` and `spawn_0` on `rustbasin`, `blackout_megaplex` and `sunken_harbor`): the traced path brightens 1% to 17% of pixels by 4 levels or more. On the close `spawn_0` poses it adds more light in the outer 10% band of the frame than in the centre (0.68 against 0.24, 0.70 against 0.28, 0.92 against 0.68 levels), which a screen-space gather cannot do; this is the off-screen evidence. A building blocking the bounce is not shown on screen at the fixed poses: the occlusion is the slope test in `rtGi.frag`, and no test or shot isolates it.
  - **Verdict against the issue's table.** Frames under 16.7 ms: met on GPU and CPU time per frame, not resolvable as a delivered frame rate in headless Chrome. Cost: met (0.68×). Off-screen sources: shown by the edge-band numbers above. Building blocks the bounce: not verified on screen. Texture units in the pass: 5. The labels still say "RAY-TRACED NEON GI" and "CURSOR RAY-TRACED GLOW".

### Living Maps Phase 5 — HTML-in-Canvas vs Canvas2D Signage Verification (`#93`)
- **Sign tiers (`#95`)**: The skyline tier (a place-name strip standing high over each base, district, portal and scene) was removed by owner decision. The street tier (prop and building signs within 70 u of the camera target, at most 1,024 quads) and the ground tier (road paint decals 10..15) remain. The wayfinding atlas keeps its 48 wide plates and 10 hazard squares; `tests/renderEffects.test.js` fails if place-name strips come back.
- **Minimap place names (`#99`)**: The place-name text labels on the minimap were removed by owner decision; the minimap keeps its icons, rings and fog. Place names stay on the inspector cards, the signs and the map tools. `tests/assetsAndUi.test.js` fails if the minimap draws place-name text again.
- **Road paint words (`#95`)**: STOP, SLOW, XING and EXIT turn by whole quarter turns so each reads upright and left to right from the default camera; arrows keep pointing the way traffic goes. The decal frame is a rotation, so no paint is mirrored. `tests/phase5Review.test.js` projects every road word on five presets through the shader's decal frame and the default camera.
- **Browser & Shipped API Check (`Google Chrome 158.0.8127.108` / `HeadlessChrome/158.0.0.0`, `http://localhost`, no origin-trial header)**:
  - **Active Path**: **HTML-in-Canvas** (`isHtmlInCanvasSupported === true`, `useHtmlInCanvas = true`, `texElementSubImage2D` active, `0` `texSubImage2D` fallback calls, `0` console/page errors).
  - **Shipped Surface**: Chrome 158 exposes `<canvas content="drawable">` (`HTMLCanvasElement.prototype.content`), `drawable` attribute on child elements, `canvas.requestPaint()`, `onpaint` (`PaintEvent.changedElements`), `WebGL2RenderingContext.prototype.texElementSubImage2D`, and `CanvasRenderingContext2D.prototype.drawElementImage` without an origin-trial token (`layoutSubtree` is `false` / unused).
  - **Live Match (`blackout_megaplex`, seed `7541`, `1280×633`, `spawn_0`, `tod=0.85`)**: `83` `signageQuads`, `59.99 FPS` (`0.90 ms renderMs`) on HTML-in-Canvas vs `59.98 FPS` (`2.40 ms renderMs`) on Canvas2D fallback.
  - **Runtime Notes for `#97`**: When this check ran, the `.sg-tile` elements lacked `drawable=""`, so per-tile uploads fell back to the full atlas, and CSS keyframe animations on the atlas raised continuous `paint` events. Since then every tile carries `drawable=""`, changed tiles upload one by one with `texElementSubImage2D(..., tile.el)` (the full atlas is the fallback when a tile upload throws), and the atlas CSS animations are no longer applied. The paint counts have not been measured again since that change.
- **Tile-by-Tile Comparison (`32 / 32` Slots, `blackout_megaplex`, seed `7541`)**:
  - **Text Parity**: All `32 / 32` slots (`wide_market`..`wide_news`, including `hq_team_0` `COMMANDER`) render the **exact same `kicker`, `title`, and `sub` strings** on HTML-in-Canvas and Canvas2D fallback.
  - **Visual Differences**:
    - `00..03` (`wide_*`): HTML renders CSS `text-shadow` neon glow + radial backdrop + animated EQ bars (`14.0–16.9%` bright px); Canvas2D renders crisp unblurred text + static frame-sampled EQ bars (`10.5–12.5%`).
    - `04..07` (`tall_*`): Vertical Kanji/ASCII (`新東京/電脳都市`, `PODS 24H/CAPSULE`, `夜食 // 24H/合成麺処`, `IRONBLOOM/VITRIX`) matches across both.
    - `08..11` (`sq_*`): Identical text; `10` (`sq_hazard`: `-184°C BREACH` / `CRYOGENIC SLIP ZONE`) wraps to 2–3 lines on HTML (partially overlapping bottom EQ bars on `08`–`10`) whereas Canvas2D `fillText(..., maxWidth)` keeps single-line layout.
    - `12..15` (`marq_*`): Identical text; HTML `@keyframes sg-ticker-scroll` translates text ±10–12% causing edge clipping at cycle extrema vs Canvas2D `scrollOffset`.
    - `16..19` (`wide_highway..wide_portal`), `20..22` (`bldg_*` w/ SVG sparkline/ring/powerbar gauges), `23..28` (`hq_team_0..5`), `29..30` (`wide_fuel`, `wide_toll`): Identical words and matching gauge geometry; `31` (`wide_news`) truncates with CSS `text-overflow: ellipsis` on HTML vs horizontal `maxWidth` scaling on Canvas2D.

### Living maps Phase 6 (#27) — First ten seconds: acceptance record (#111)

Measured on the merged base after Phase 5. The start-view rows use the seed a default lobby deploy plays (the curated seed, which the lobby card also draws) and the fog each spawn's player has at tick 0, when the intro hands over.

| Row | Result | Test or record |
| :-- | :-- | :-- |
| Final intro pose is the default pose (fixed 48° pitch) | 77 of 77 spawns, at 16:9 and 21:9 | `tests/matchIntroFraming.test.js`, `tests/matchIntro.test.js` |
| No rival start in any frame of the 10 s path | 77 of 77 spawns, at 16:9 and 21:9 | `tests/matchIntroFraming.test.js` |
| Tiles explored by the intro | 0 | `tests/matchIntro.test.js` |
| Skip to camera and HUD control under 100 ms | Met for a forced finish (a loaded save, a net start). Since #152 no input skips the intro: keys, clicks and the wheel are held until it ends on the base, and reach no pause, selection, dialog or HUD button | `tests/phase6Review.test.js`, `tests/matchIntro.test.js` |
| Same first tick on every peer | Met on the net mesh, for an early start and for the timeout | `tests/matchIntroNet.test.js`, `tests/phase6Review.test.js` |
| Start view: a road leaves the 16:9 frame | 77 of 77 | `tests/matchIntroStartView.test.js` |
| Start view: a lit scene's skyline sign beyond the base stand-off in the 16:9 frame | 67 of 77, the Phase 3 (#81) rule and audit | `tests/matchIntroStartView.test.js` |
| Start view: that sign explored at hand-over | **41 of 77 measured after #112, accepted by owner decision** (was 45, accepted by owner decision; the cover field hosts shift the scene draw and four signs now stand past the 20-tile opening reveal) | `tests/matchIntroStartView.test.js` |
| Frame time | See below | `tools/measure-intro-frames.mjs` |
| No intro (mode `never`, or `first_visit` on a seen map): the camera still travels onto the base | Met. The locked 3.2 s opening glide from #151 runs instead of placing the camera; input does not end it early; reduced motion, loaded saves and rejoins place the camera with no move | `tests/phase6Review.test.js`, `tests/hudRedesign.test.js` |

**Start view under tick-0 fog.** The sign is often just outside the opening reveal. The reveal is a 20-tile circle round the player's start and the Phase 3 rule stands the sign 18 tiles out or more, so only a sign in that 2-tile ring starts explored. At 22 spawns the sign is in the frame but on an unexplored tile and is not drawn at hand-over: `bridgehead:0`, `slag_delta:1`, `quadrant_megaplex:0`, `quadrant_megaplex:3`, `fourway_overpass:0`, `fourway_overpass:1`, `fourway_overpass:2`, `vitrix_basin:1`, `vitrix_basin:2`, `vitrix_basin:3`, `six_sector_ring:2`, `spire_citadel_hex:1`, `spire_citadel_hex:2`, `spire_citadel_hex:5`, `orbital_graveyard:2`, `maglev_ringline:0`, `shattered_causeway:1`, `resonator_spire:3`, `resonator_spire:5`, `blackout_megaplex:0`, `neon_undercity:3`, `nomad_badlands:5`. The test names them and fails if the list changes. The owner accepted the row as it stands: the opening reveal and the sign placement are unchanged.

**Frame time.** `node tools/measure-intro-frames.mjs`, headless Chrome 158, ANGLE Metal on an Apple M2 Max, 1280×720, quality high, PerfGovernor off and read back as level 0 on every frame, intro mode always, a fresh browser per map, the full intro with no skip. The machine was running other test gates at the time (load average 10 to 25). GPU time is a `TIME_ELAPSED` query around each frame callback (no disjoint results were dropped); CPU time is the time spent in the frame callbacks; the gap is the time since the previous delivered frame.

| Map | Seed | Frames | GPU under 16.7 ms | GPU median / p95 / max | CPU under 16.7 ms | CPU median / p95 / max | Gap median / max |
| :-- | --: | --: | --: | :-- | --: | :-- | :-- |
| `rustbasin` | 104729 | 557 | 100% | 4.19 / 6.88 / 10.24 ms | 100% | 1.5 / 2.6 / 13.6 ms | 16.7 / 333.2 ms |
| `blackout_megaplex` | 7541 | 565 | 100% | 4.65 / 7.39 / 12.46 ms | 100% | 1.6 / 2.7 / 16.4 ms | 16.7 / 466.6 ms |
| `maglev_ringline` | 5309 | 553 | 100% | 3.48 / 7.17 / 11.11 ms | 99.82% | 1.6 / 2.9 / 17.4 ms | 16.7 / 550.0 ms |
| `bridgehead` | 224737 | 553 | 100% | 5.30 / 7.31 / 11.44 ms | 100% | 1.6 / 2.6 / 13.2 ms | 16.7 / 449.9 ms |
| `nomad_badlands` | 14951 | 554 | 100% | 4.15 / 7.67 / 11.97 ms | 100% | 1.8 / 2.9 / 16.1 ms | 16.7 / 616.7 ms |

- **Verdict.** GPU time is under 16.7 ms in every frame of all five intros. CPU time is under 16.7 ms in every frame but one: frame 0 on `maglev_ringline` (17.4 ms). That frame and the largest CPU frame on every map are frame 0, under the black curtain.
- **The long gap.** On every map the largest gap (333 to 617 ms) is before frame 1, also under the curtain: the first frame of a new match. After it, the delivered gap has a median of 16.7 ms. The gap does not decide the row, because headless Chrome paces frames itself.

**Browser checks** on `rustbasin`, `bridgehead`, `maglev_ringline` and `blackout_megaplex`: the tick stays 0 until hand-over, the opening is graded dark and releases to the map's time of day, the title lands at about 4 s, and the HUD (including the diplomacy drawer on four-player maps) is hidden until hand-over. The road wave reads as a faint line. With the Phase 5 skyline place-name strips gone, the frames carry no floating place names; the intro uses only the title card for the map name.

**When the intro does not play.** The opening is the locked glide from #151. It starts from master's start pose: the map centre pulled 72% of the way toward the first urban district, at the default height plus 16. It ends on the pose that "Reset camera at match start" picks. Clicks, drags, the wheel, camera and jump keys, the minimap, and a WebMCP tour or camera focus all wait until the camera reaches the base. A pause holds the glide in place. Checked in the browser on `rustbasin` and `maglev_ringline`, with the intro set to `always` and to `never`:
- With `always`, the intro ends on the base. Since #152 no input ends it early.
- With `never`, and with `first_visit` on a seen map, the camera glides from the map centre onto the base.
- With `never`, real clicks, a drag, wheel turns, camera keys and a right click during the glide left the path and the landing unchanged.

### Living Maps Later — Infantry Cover Fields (`#112`)
- **Static deterministic cover fields (`src/game/map/coverFields.ts`, `sceneComposer.ts`, `mapThemes.ts`, `map.coverFields`)**:
  - A cover field is a static zone (`radius: 6.5`, `damageMult: 0.78`, i.e. `-22%` incoming damage for ground infantry, nothing for vehicles or aircraft). It adds no saved state: fields are regenerated from the map seed and have no effect with `sceneRules: false`.
  - Fields come only from the 4 ruin kits `megastructure_remnant`, `shanty_settlement`, `quarry_crusher_pit` and `sign_boneyard_lot`. Every preset theme lists at least one of them in `PRESET_MAP_THEMES` (`neon_undercity` lists `sign_boneyard_lot` in place of `shanty_settlement`), and every preset has at least one field at its played seed.
  - Placement: the composer places a theme's host kits as a set, one site per spawn sector at about the same walk distance from that sector's spawn. A host kit may stand once per spawn even where its own cap is 1; the audit's cap row allows exactly that for host kits.
  - Fields stay at least `18` tiles from every spawn, `8` from objective sites and hazards, and `7` from salvage.
  - Fairness rule: for each spawn, take the walk distance to its nearest field; the spread `(max - min) / mean` must be `<= 0.15`. The generator applies it once every prop stands, on the audit's own walk measure: fields are grouped one per player, groups are kept first, then lone fields, and a field that would break the band is dropped (its scene stays, without cover).
  - Map generator version `6` (`MAPGEN_VERSION`). The map audit baseline was taken again from this generator; the preset `nonTapPowerLinks` floor is `226` (one link fewer on `hex_crossing` and on `terrace_mesa`).
- **Combat**: cover applies to every hit except radiation. Wall cover (`0.7`) and field cover do not stack; the stronger of the two applies.
- **AI (`src/game/ai/perception.ts`, `coverTactics.ts`, `squadCommander.ts`)**: the AI only knows fields it has explored. It stages spare infantry in the nearest known field on its own side within `150` u of home (at most `6` units per field; the home reserve only uses a field within `45` u), and does not pull units while an attack wave is forming. An attack may stage in a known field `10`-`40` u from its target, on the approach. Covered enemy infantry counts as tougher (`1 / damageMult`) in its threat estimate.
- **Map tell and inspector (`groundLayers.ts`, `terrainCel.frag`, `mapObjects.ts`, `entityStats.ts`)**: an inked ring on the outer band of an explored field, which keeps road paint and hazard rings intact. Site and unit inspectors show the cover rule only when the field is explored and rules are on.
- **Audit and tests**: `mapAudit` reports `coverFieldsCount` and each spawn's walk to its nearest field (`coverFieldsWalkSpread`). The rows are checked in `tests/mapAuditCoverFields.test.js` (21 presets) and `tests/mapAuditCoverFieldsSweep.test.js` (24 procedural configs); rule, combat, AI and ring checks are in `tests/coverFieldsReview.test.js`.
- **Balance**: not measured. By owner decision the mirror-balance rows for this change are recorded as not measured; no win-rate claim is made.

---

### Living maps Phase 2b (#64) — Mirror-match balance: not measured, by decision

`npm run balance` (`tools/mirror-balance.mjs`, outside `verify:all`) plays two sides of the same faction, difficulty and personality on a symmetric preset, once with `sceneRules: true` and once with `sceneRules: false` on the same seed. A match ends with side 0 winning, side 1 winning, or undecided at the tick cap. There is no score fallback, and win rate and median length are taken over decided matches only.

Quick run, 4 presets, 1 seed each, cap 36,000 ticks (1,800 s of game time), 3,500 starting credits, 1,530 s wall:

| Preset | Rules on: decided / total | Rules off: decided / total |
|---|---:|---:|
| `rustbasin` | 0 / 1 | 0 / 1 |
| `caldera` | 0 / 1 | 0 / 1 |
| `terrace_mesa` | 0 / 1 | 0 / 1 |
| `sunken_harbor` | 1 / 1 (side 0, elimination at 1,191.5 s) | 0 / 1 |
| **Overall** | **1 / 4 (25%)** | **0 / 4 (0%)** |

A second quick run at 72,000 ticks and 10,000 starting credits was stopped before it finished, so it has no result. Fewer than 70% of matches are decided, so the 45-55% side 0 row and the 15% median length row are not measured. The owner decided that Phase 2b merges with both rows recorded as not measured. No row was loosened, and no full run was made. A later check on `quadrant_megaplex` and `fourway_overpass` (rules on and off, one seed, 24,000 ticks) also ended undecided in all four matches, with no relic ascendance. Measuring them needs mirror matches that finish (a longer cap, more credits, or a victory rule that ends matches sooner).

## How to Run
```bash
npm run dev
# Game:     http://localhost:5173/
# Mesh Lab: http://localhost:5173/tools/mesh-preview.html
```
Verify full TypeScript, lint, format, GLSL shaders, Vitest suites, and production build anytime:
```bash
npm run verify:all
# Or run simulation/asset Vitest suites directly:
npm run test
```
