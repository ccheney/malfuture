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
| **Music OST** | `assets/music/*.mp3`<br>`assets/music/stingers/*.mp3` | **75 + 8** | `49` ambient (incl. `24` beatless) + `23` battle + `3` cataclysm (`75` OST tracks, incl. `8` Phase 4 `#92` Suno `v6` theme-pack tracks) + `8` two-second Suno discovery stingers; pinned by `tests/assetsAndUi.test.js`. Commercial release of Suno compositions requires an active paid plan with downloads inside the monthly allotment. |
| **Sound Effects (SFX)** | `assets/sfx/*.mp3` | **140** | Core ElevenLabs `eleven_text_to_sound_v3` cues + variations + Wave 1 (`11`) & Wave 2 SFX (`125` baseline) + Phase 4 (`#91`) `10` looping ambience beds (`amb_*.mp3`) & `5` environmental one-shots (`amb_oneshot_*.mp3`) generated with `eleven_text_to_sound_v2`. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |
| **Faction Voice Lines** | `assets/sfx/voices/<faction>/*.mp3` | **190** | `32` tactical cues + `6` `_v2` takes × `5` factions (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`); pinned by `tests/assetsAndUi.test.js`. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |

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
| `crystal` | `assets/sfx/amb_crystal.mp3` | 22s Loop Bed | Ethereal crystalline mineral shimmer and delicate harmonic glassy resonance hum |
| `rain_metal` | `assets/sfx/amb_rain_metal.mp3` | 22s Loop Bed | Steady rainfall tapping and drumming evenly on corrugated sheet metal roofs |
| `geothermal` | `assets/sfx/amb_geothermal.mp3` | 22s Loop Bed | Deep continuous low-frequency geothermal steam vent rumble and pressurized earth hiss |
| `chime` | `assets/sfx/amb_oneshot_chime.mp3` | 3.0s One-Shot | Two-tone cyberpunk industrial district loudspeaker PA chime, clean crisp chime |
| `ship_horn` | `assets/sfx/amb_oneshot_ship_horn.mp3` | 3.5s One-Shot | Single deep distant cargo freighter foghorn blast across dark harbor water |
| `arc_pop` | `assets/sfx/amb_oneshot_arc_pop.mp3` | 2.5s One-Shot | Sharp high-voltage electrical arc snap and brief transformer spark pop |
| `gantry_creak` | `assets/sfx/amb_oneshot_gantry_creak.mp3` | 3.0s One-Shot | Heavy steel port gantry crane structural girder groaning and metal creak |
| `far_siren` | `assets/sfx/amb_oneshot_far_siren.mp3` | 3.5s One-Shot | Very distant solitary cyberpunk city patrol siren wail fading in mist |

---

## Phase 4 Theme Music & Discovery Stingers Provenance (`#92`, Suno Platinum `v6` / `sounds-create`, 2026-12-04)

Shared style block across all 8 theme tracks: `dark cyberpunk industrial sci-fi score, analog sub bass pulse, atmospheric dystopian synth pad, crisp metallic percussion, ... clean mix`.

| ID / Clip ID | File | Kind / Duration | Style / Description |
|---|---|---|---|
| `theme-frontier-dust-pulse` (`864d502d-1fdc-4111-913f-6ded45a1bd38`) | `assets/music/theme-frontier-dust-pulse.mp3` | `ambient` (75s, `v6`) | Shared style + frontier wasteland slide guitar overtones, moody neon ambience |
| `theme-frontier-canyon-convoy` (`e8053826-4b3c-48e4-a25d-c3bc188f6295`) | `assets/music/theme-frontier-canyon-convoy.mp3` | `battle` (74.8s, `v6`) | Shared style + frontier wasteland slide guitar overtones, moody neon ambience |
| `theme-blackout-neon-protocol` (`083b1f19-8ecf-45be-bd1d-ed9e3f08465d`) | `assets/music/theme-blackout-neon-protocol.mp3` | `ambient` (74.8s, `v6`) | Shared style + driving darksynth arpeggio, blackout neon rain tension |
| `theme-blackout-darksynth` (`18de56ff-1d18-4187-8e79-6246e85c712a`) | `assets/music/theme-blackout-darksynth.mp3` | `battle` (74.6s, `v6`) | Shared style + driving darksynth arpeggio, blackout neon rain tension |
| `theme-sunken-harbor-tide` (`f8430782-6825-4a69-88e0-171f70353bfc`) | `assets/music/theme-sunken-harbor-tide.mp3` | `ambient` (74.8s, `v6`) | Shared style + deep sonar echo, toxic acid harbor tide texture |
| `theme-sunken-toxic-drift` (`3994ab01-48ad-4576-a265-98925bdd01d4`) | `assets/music/theme-sunken-toxic-drift.mp3` | `beatless` (74.8s, `v6`) | Shared style + deep sonar echo, toxic acid harbor tide texture |
| `theme-voltaic-spire-resonance` (`6921ab26-59de-4f05-8723-642e767ff370`) | `assets/music/theme-voltaic-spire-resonance.mp3` | `ambient` (74.8s, `v6`) | Shared style + crystalline harmonic chime, voltaic smelter drive |
| `theme-foundry-smelter-drive` (`8747380e-9843-482c-a3c3-a28529607613`) | `assets/music/theme-foundry-smelter-drive.mp3` | `battle` (74.8s, `v6`) | Shared style + crystalline harmonic chime, voltaic smelter drive |
| `toll-checkpoint` (`4e680c72-68dc-436f-9879-03290e5f7f0f`) | `assets/music/stingers/discover-toll-checkpoint.mp3` | Stinger (3.2s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, toll gate chord swell |
| `cargo-harbor` (`ec42c498-7656-4d26-805d-b99a33606524`) | `assets/music/stingers/discover-cargo-harbor.mp3` | Stinger (4.0s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, cargo harbor chord swell |
| `orbital-wreck` (`12991e04-dfe1-419e-b267-36493831f084`) | `assets/music/stingers/discover-orbital-wreck.mp3` | Stinger (6.0s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, orbital wreck brass swell |
| `geothermal-flare` (`c11ae0c6-e6ac-416f-8bec-7242b013c65e`) | `assets/music/stingers/discover-geothermal-flare.mp3` | Stinger (6.0s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, geothermal flare swell |
| `monorail-overpass` (`3b2d74b9-947f-43a5-99e8-f3fef958cd8e`) | `assets/music/stingers/discover-monorail-overpass.mp3` | Stinger (4.0s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, monorail crystalline bell |
| `bio-glade` (`c300b43d-e884-4d7b-b2be-a50adfc29c2b`) | `assets/music/stingers/discover-bio-glade.mp3` | Stinger (4.8s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, bio conservatory bell chord |
| `tunnel-portal` (`99bf317c-04e6-4022-8721-0234cc65a3ec`) | `assets/music/stingers/discover-tunnel-portal.mp3` | Stinger (5.0s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, tunnel voltage chime |
| `grid-substation` (`94fca948-ffb2-4a27-8d0b-a1226dc310b8`) | `assets/music/stingers/discover-grid-substation.mp3` | Stinger (5.6s, `sounds-create`) | 2-second dark cyberpunk industrial sci-fi synth discovery sting, substation voltage chime |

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

### Living Maps Phase 4 — Baked Light Map, Ground Decals, Theme Haze & Height-Field RTGI Spike (`#82`, `#83`, `#88`, `#113`)
- **Ground Layers (`src/engine/render/groundLayers.ts`, `terrainPass.ts`, `terrainCel.frag`)**:
  - Added `384×384` RGBA8 fog-aware baked light map (`#82`, `576 KB`), `384×384` RGBA8 ground decal ID/param texture + `256×256` RGBA8 procedural decal atlas (`#83`, `832 KB`, reserving decal IDs `10..15` for `#95` road paint), and theme-driven height/zoom-faded sky haze (`#88`).
- **`#113` Map-Space Height-Field RTGI Spike — Measured Decision (SHIPPED)**:
  - Uploaded a `384×384` `RG8` map-space height field (`288 KB`, terrain height + static prop + dynamic building heights; combined ground-layer GPU memory `1,736,704` bytes = **`1.66 MB` `< 2 MB`**) and marched 6×5 map-space rays against `uBakedLightTex` (`#82`) + 4×3 local dynamic screen-space taps (`<= 96` GI taps/px vs `120` in the 40-tap screen-space filter, `0.80×` tap count) while preserving `rtBlur.frag`, `rayTracing` / `allowRtGi` keys, and the existing `"RAY-TRACED NEON GI"` / `"CURSOR RAY-TRACED GLOW"` labels.
  - **Headless Chrome (`1280×720`, `blackout_megaplex` `tod=0.85`, PerfGovernor level 0, 0 console errors)**:
    - Isolated `960×540` RTGI pass (`gl.readPixels`-synced, 200 iterations): **`0.027 ms`** vs **`0.038 ms`** baseline 40-tap screen-space (**`0.71×`** cost, well under `<= 2×` budget).
    - Full-frame `renderMs` & FPS: `night_overview` (`camH=102`) **`0.980 ms`** / **`60.02 FPS`** (baseline `1.027 ms` / `60.00 FPS`); `spawn_0` (`camH=48`) **`0.673 ms`** / **`60.00 FPS`** (`<< 16.7 ms/frame`).
    - Occlusion & off-screen light check (`readPixels`, zero `uEmissiveTex` on screen): unoccluded open ground `[13, 10, 4, 255]` vs building-occluded `[1, 1, 1, 255]` vs screen-space fallback `[2, 2, 2, 255]`.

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
