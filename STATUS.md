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
- [x] **Phase 7**: ElevenLabs SFX v3 Studio Audio (72 clips, 4-variation shuffle & anti-stacking), 3D Camera Spatialization (zoom + distance + yaw pan + air low-pass), Priority-First 9-Track Music Rotation & Logical Zero-Shift HUD
- [x] **Phase 8**: **MALFUTURE** Living Cyberpunk Megacity Overhaul, Destructible City & Deep 3D Craters, 10× Miniature Traffic & Multi-Altitude Skyways, Tactical Phosphor Radar, 3rd Faction (**Chitin Covenant**) + **90 Bespoke Faction 3D Models** (51 buildings + 39 non-humanoid units) & Live 3D Icon Baker, **12 Pre-Built Maps + Procedural Generator**, 6-Player Custom Skirmish Lobby & **Zero-Backend WebRTC P2P Multiplayer**, On-Ground Laser Construction & Returning Finite-Ammo Drone Swarms, **42-Track True-Shuffle OST + 30 ElevenLabs Robotic Vocoder Voice Lines**, Auto-Save/Resume + Navigation Guard, and Zero-Fidelity-Loss Performance Pass (`38/38` PASS, `60.0 FPS`)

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
| **Sound Effects (SFX)** | `assets/sfx/*.mp3` | **140** | Core ElevenLabs `eleven_text_to_sound_v3` cues + variations + Wave 1 (`11`) & Wave 2 SFX (`125` baseline) + Phase 4 (`#91`) `10` looping ambience beds (`amb_*.mp3`) & `5` environmental one-shots (`amb_oneshot_*.mp3`) generated with `eleven_text_to_sound_v2`. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |
| **Faction Voice Lines** | `assets/sfx/voices/<faction>/*.mp3` | **190** | `32` tactical cues + `6` `_v2` takes × `5` factions (`ironbloom`, `glassbone`, `chitin`, `aurelia`, `rustborn`); pinned by `tests/assetsAndUi.test.js`. Commercial release requires an active ElevenLabs paid plan carrying a commercial licence. |
| **Signage Posters** | `assets/posters/poster_*.png` | **8** | Phase 5 (`#98`) `256×256` PNG poster tiles generated via Nano Banana (`gemini-3.1-flash-image`) and wired into `HtmlSignageAtlas` (HTML-in-Canvas + Canvas2D fallback); pinned by `tests/assetsAndUi.test.js`. |

---

## Wave 7 Reference Sheet Registry & Provenance Log

Shared template: neutral `#7d828a` studio-grey background, 48° hero pitch (`45°` yaw, `34°` FOV), 3 elevations at uniform scale, 5 swatches derived from `src/assets/palette.ts`, and emissive/beacon call-outs. Night variants edit lighting only with fixed geometry.

| ID | Family | Day & Night Sheet Paths | Tool / Model | Date | Prompt Summary |
|---|---|---|---|---|---|
| `W7-01` | Energy & Signal | `docs/references/ref_w7_energy_signal_day.png`<br>`docs/references/ref_w7_energy_signal_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: substation yard, heliostat receiver tower, relay mast, wind turbine, battery bank, geothermal wellhead (daylit & cold-flood / red-beacon night lighting edit). |
| `W7-02` | Extraction & Process | `docs/references/ref_w7_extraction_process_day.png`<br>`docs/references/ref_w7_extraction_process_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: refinery column cluster, spherical tank, pump house, pipeline straight/elbow/expansion loop, quarry crusher, conveyor run, mine headframe, outfall weir (day & flare/valve-lit night). |
| `W7-03` | Logistics & Waste | `docs/references/ref_w7_logistics_waste_day.png`<br>`docs/references/ref_w7_logistics_waste_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: gantry crane, container stack, magnet crane, scrap piles (S/M/L), crushed-car stack, landfill mound, drone charging pad (day & high-mast / pad-ring night). |
| `W7-04` | Ruins & Megastructure | `docs/references/ref_w7_ruins_megastructure_day.png`<br>`docs/references/ref_w7_ruins_megastructure_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: megastructure rib, collapsed span, fallen deck slab, dam segment, dead billboard frame, sign boneyard heap, ruined wall corner, broken pylon (day & sparse surviving-strip night). |
| `W7-05` | Settlement | `docs/references/ref_w7_settlement_day.png`<br>`docs/references/ref_w7_settlement_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: shanty huts (2 forms), market stall, string-light pole, frontier greenhouse tunnel, water collector, brazier, shrine gate (day & warm window / string-light night). |
| `W7-06` | Border & Security | `docs/references/ref_w7_border_security_day.png`<br>`docs/references/ref_w7_border_security_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: wall segment, watchtower with searchlight, barrier arm, chevron post row, tank traps (day & searchlight/strobe night). |
| `W7-07` | Crossing Hardware | `docs/references/ref_w7_crossing_hardware_day.png`<br>`docs/references/ref_w7_crossing_hardware_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: viaduct pier & deck, roofed tunnel portal, causeway culvert, interchange ramp, reflector posts (day & deck-lamp / portal-spill night). |
| `W7-08` | Natural Variety | `docs/references/ref_w7_natural_variety_day.png`<br>`docs/references/ref_w7_natural_variety_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: dead tree, stump cluster, boulder field, rock spire, reed bed, dry grass tuft, thorn scrub, marsh fungus (day & cool moonlight / bioluminescent night). |
| `W7-09` | Ground Clutter | `docs/references/ref_w7_ground_clutter_day.png`<br>`docs/references/ref_w7_ground_clutter_night.png` | `image-generator` / Nano Banana (`gemini-3.1-flash-image`) | 2026-12-04 | Moebius ligne-claire orthogonal sheet on `#7d828a` grey at 48° pitch: barrel cluster, tyre stack, cone row, cable spool, pallet stack, tarped cargo (day & barrel-fire / reflector night). |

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

| Map ID / Clip ID | File | Tempo / Key / Duration | Model / Date | Prompt Suffix |
|---|---|---|---|---|
| `rustbasin` (`4b9e318b-8e53-41e9-8df2-ec378b929211`) | `assets/music/stingers/intro-rustbasin.mp3` | 96 BPM · Dm · 6.76s | `sounds-create` · `2026-12-04` | frontier wasteland slide guitar shimmer, rising swell into deep gantry impact hit at midpoint |
| `bridgehead` (`e5a468e2-d814-4b48-9c39-6a5b333ad479`) | `assets/music/stingers/intro-bridgehead.mp3` | 76 BPM · Cm · 6.00s | `sounds-create` · `2026-12-04` | neon underpass darksynth tension swell into crisp sub-bass title impact hit |
| `caldera` (`f96ae801-219b-46b6-a729-61993d3b9ee5`) | `assets/music/stingers/intro-caldera.mp3` | 106 BPM · Gm · 4.76s | `sounds-create` · `2026-12-04` | voltaic reactor harmonic chime swell into charged plasma impact hit |
| `triad_foundry` (`2fa6f81a-60d3-4d6b-b1a0-b9b144de6cb1`) | `assets/music/stingers/intro-triad_foundry.mp3` | 90 BPM · C#m · 6.80s | `sounds-create` · `2026-12-04` | heavy smelter foundry steam swell into metallic anvil chord hit |
| `hex_crossing` (`80d46a55-874b-478d-8c6c-a61612dde906`) | `assets/music/stingers/intro-hex_crossing.mp3` | 94 BPM · Em · 6.00s | `sounds-create` · `2026-12-04` | cyber highway nexus arpeggio swell into crisp glass-steel title hit |
| `slag_delta` (`5d4e5e3a-d45f-4f3d-a5e4-9c5d4f9c90ff`) | `assets/music/stingers/intro-slag_delta.mp3` | 86 BPM · Fm · 8.00s | `sounds-create` · `2026-12-04` | toxic acid delta sonar ping swell into hollow industrial title hit |
| `quadrant_megaplex` (`c43482f5-99a4-4657-9802-98a6e588afda`) | `assets/music/stingers/intro-quadrant_megaplex.mp3` | 76 BPM · Cm · 7.92s | `sounds-create` · `2026-12-04` | rain-slick megacity neon arpeggio swell into crisp glass-sub title impact hit |
| `fourway_overpass` (`47312ff8-4b01-44ee-93a7-f87c488b4d02`) | `assets/music/stingers/intro-fourway_overpass.mp3` | 88 BPM · Em · 6.40s | `sounds-create` · `2026-12-04` | chrome highway overpass turbine swell into tight kinetic synth title impact hit |
| `vitrix_basin` (`d7246137-952e-476e-b1f1-362236978c15`) | `assets/music/stingers/intro-vitrix_basin.mp3` | 80 BPM · Gm · 5.20s | `sounds-create` · `2026-12-04` | glowing crystal basin resonance swell into deep obsidian bass title impact hit |
| `six_sector_ring` (`bb8f0f6b-844b-439c-905e-a19b0a2de649`) | `assets/music/stingers/intro-six_sector_ring.mp3` | 74 BPM · Am · 7.20s | `sounds-create` · `2026-12-04` | high-altitude orbital ring shimmer swell into wide sub-bass horizon hit |
| `spire_citadel_hex` (`bbbe4243-6c52-48d0-b5fc-451745d08f8d`) | `assets/music/stingers/intro-spire_citadel_hex.mp3` | 78 BPM · F#m · 5.00s | `sounds-create` · `2026-12-04` | dark monolith citadel harmonic swell into resonant crystalline cathedral hit |
| `grand_causeway` (`90ec1c98-1797-4551-8bc4-c7f59eb81961`) | `assets/music/stingers/intro-grand_causeway.mp3` | 86 BPM · Fm · 6.40s | `sounds-create` · `2026-12-04` | grand oceanic viaduct brass swell into sweeping titanium chord impact hit |
| `orbital_graveyard` (`34f69024-bfc1-4bad-97b4-dde26bdbcf70`) | `assets/music/stingers/intro-orbital_graveyard.mp3` | 74 BPM · Dm · 6.40s | `sounds-create` · `2026-12-04` | orbital hulk wreckage somber synth swell into hollow deep-space metal impact hit |
| `maglev_ringline` (`7bb12e36-049c-49b2-a9f7-c2b55346d3dd`) | `assets/music/stingers/intro-maglev_ringline.mp3` | 76 BPM · Cm · 5.20s | `sounds-create` · `2026-12-04` | high-speed maglev transit turbine whoosh swell into sleek neon chord hit |
| `shattered_causeway` (`8419c806-cec5-49df-b6c5-622f6342f9a3`) | `assets/music/stingers/intro-shattered_causeway.mp3` | 88 BPM · Em · 8.00s | `sounds-create` · `2026-12-04` | fractured coastal bridge wind and wave synth swell into heavy structural chord hit |
| `resonator_spire` (`c485a834-df76-4c49-823b-d047e8c0375a`) | `assets/music/stingers/intro-resonator_spire.mp3` | 78 BPM · F#m · 8.00s | `sounds-create` · `2026-12-04` | monolith harmonic spire crystal overtone swell into massive resonant bell hit |
| `blackout_megaplex` (`e9004c6e-1d1d-4529-adf0-33bb07b4cb3d`) | `assets/music/stingers/intro-blackout_megaplex.mp3` | 80 BPM · Cm · 6.40s | `sounds-create` · `2026-12-04` | blackout power-grid breaker charge swell into heavy darksynth bass drop hit |
| `sunken_harbor` (`c5caf3dd-0cfe-4caa-aa46-83c66d6bdf19`) | `assets/music/stingers/intro-sunken_harbor.mp3` | 86 BPM · Fm · 6.64s | `sounds-create` · `2026-12-04` | deep sonar beacon echo swell into flooded harbor brass impact hit |
| `terrace_mesa` (`c61dbfb3-5a0a-409c-91e8-0d851f1c54c1`) | `assets/music/stingers/intro-terrace_mesa.mp3` | 74 BPM · Am · 6.80s | `sounds-create` · `2026-12-04` | red canyon mesa wind drone swell into dusty slide guitar and drum hit |
| `neon_undercity` (`df243874-7d90-4d92-9b54-35637657027e`) | `assets/music/stingers/intro-neon_undercity.mp3` | 76 BPM · Cm · 6.80s | `sounds-create` · `2026-12-04` | subterranean neon transit tunnel pulse swell into damp alley synth impact hit |
| `nomad_badlands` (`3beeb315-7058-4fba-bda6-a5a40e510104`) | `assets/music/stingers/intro-nomad_badlands.mp3` | 96 BPM · Dm · 5.20s | `sounds-create` · `2026-12-04` | desert convoy turbine dust swell into punchy nomad percussion and bass hit |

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
- **ElevenLabs SFX v3 Studio Library (`assets/sfx/*.mp3`, 72 files)**:
  - Generated 24 core sound effects via ElevenLabs `eleven_text_to_sound_v3`, plus 3 extra variations each for 16 frequent UI, harvesting, weapon, and explosion cues (48 additional files = 72 `.mp3` clips total, all 25.9–46.4 KB).
- **Audio Engine Overhaul (`src/engine/audio.js`)**:
  - Preloads & decodes all 72 `.mp3` buffers with procedural synthesis fallback while loading/headless.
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
  - **30 ElevenLabs Faction Voice Lines** (10 tactical cues × 3 factions) processed through a **3-level per-faction Robotic Vocoder DSP chain** alongside **72 ElevenLabs SFX v3 variations** and faction-tuned acoustic profiles.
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

### Living Maps Phase 5 — HTML-in-Canvas vs Canvas2D Signage Verification (`#93`)
- **Browser & Shipped API Check (`Google Chrome 158.0.8127.108` / `HeadlessChrome/158.0.0.0`, `http://localhost`, no origin-trial header)**:
  - **Active Path**: **HTML-in-Canvas** (`isHtmlInCanvasSupported === true`, `useHtmlInCanvas = true`, `texElementSubImage2D` active, `0` `texSubImage2D` fallback calls, `0` console/page errors).
  - **Shipped Surface**: Chrome 158 exposes `<canvas content="drawable">` (`HTMLCanvasElement.prototype.content`), `drawable` attribute on child elements, `canvas.requestPaint()`, `onpaint` (`PaintEvent.changedElements`), `WebGL2RenderingContext.prototype.texElementSubImage2D`, and `CanvasRenderingContext2D.prototype.drawElementImage` without an origin-trial token (`layoutSubtree` is `false` / unused).
  - **Live Match (`blackout_megaplex`, seed `7541`, `1280×633`, `spawn_0`, `tod=0.85`)**: `83` `signageQuads`, `59.99 FPS` (`0.90 ms renderMs`) on HTML-in-Canvas vs `59.98 FPS` (`2.40 ms renderMs`) on Canvas2D fallback.
  - **Runtime Notes for `#97`**: Individual `.sg-tile` elements currently lack `drawable=""` (only `#world-signage-atlas` carries it), so per-tile `texElementSubImage2D(..., tile.el)` threw `InvalidStateError` and fell back cleanly to full-atlas `texElementSubImage2D(..., this._atlasEl)`; CSS keyframe animations on `#world-signage-atlas` also trigger continuous `paint` events (`197` events vs `13` `requestPaint()` calls in 2.5s).
- **Tile-by-Tile Comparison (`32 / 32` Slots, `blackout_megaplex`, seed `7541`)**:
  - **Text Parity**: All `32 / 32` slots (`wide_market`..`wide_news`, including `hq_team_0` `COMMANDER`) render the **exact same `kicker`, `title`, and `sub` strings** on HTML-in-Canvas and Canvas2D fallback.
  - **Visual Differences**:
    - `00..03` (`wide_*`): HTML renders CSS `text-shadow` neon glow + radial backdrop + animated EQ bars (`14.0–16.9%` bright px); Canvas2D renders crisp unblurred text + static frame-sampled EQ bars (`10.5–12.5%`).
    - `04..07` (`tall_*`): Vertical Kanji/ASCII (`新東京/電脳都市`, `PODS 24H/CAPSULE`, `夜食 // 24H/合成麺処`, `IRONBLOOM/VITRIX`) matches across both.
    - `08..11` (`sq_*`): Identical text; `10` (`sq_hazard`: `-184°C BREACH` / `CRYOGENIC SLIP ZONE`) wraps to 2–3 lines on HTML (partially overlapping bottom EQ bars on `08`–`10`) whereas Canvas2D `fillText(..., maxWidth)` keeps single-line layout.
    - `12..15` (`marq_*`): Identical text; HTML `@keyframes sg-ticker-scroll` translates text ±10–12% causing edge clipping at cycle extrema vs Canvas2D `scrollOffset`.
    - `16..19` (`wide_highway..wide_portal`), `20..22` (`bldg_*` w/ SVG sparkline/ring/powerbar gauges), `23..28` (`hq_team_0..5`), `29..30` (`wide_fuel`, `wide_toll`): Identical words and matching gauge geometry; `31` (`wide_news`) truncates with CSS `text-overflow: ellipsis` on HTML vs horizontal `maxWidth` scaling on Canvas2D.
  - **Comparison Captures (`/tmp/phase5_html_check/`)**: `match_html.png`, `match_canvas2d.png`, `atlas_html.png`, `atlas_c2d.png`, `city_html.png`, `city_canvas2d.png`.

### Living Maps Phase 6 — Intro Acceptance & PerfGovernor-0 Telemetry (#111)
- **Acceptance Suite (`tests/matchIntro.test.js`, `5 / 5` PASS)**:
  - **Final Intro Pose === Default Pose**: Fixed `48°` pitch (`CAMERA_PATH_FIXED_PITCH_DEG`), exact `(x, z, height)` termination on `defaultPose`, preserving `savedCameraHeight` when `resetCameraAtStart === false` and resetting to `CAMERA_DEFAULTS.defaultHeight` when `true`.
  - **Zero Fog Exploration**: Full 10s intro (`601` 60 Hz samples on `blackout_megaplex` and `rustbasin`) leaves `sim.fog.grid` and `sim.fog.version` unchanged (`0` tiles explored) while keeping every waypoint strictly on the player's side and excluding enemy bases, `rule` kits, and hazards.
  - **Instant Skip `< 100 ms`**: `MatchIntroSession.skip()` and `MatchIntroOverlay.skipImmediate()` unlock camera, HUD, and DOM synchronously in `< 1 ms` (`< 100 ms`), with `pointerdown`/`mousedown`/`click`/`wheel`/`keydown` listeners and replay/reconnect/saved-game/reduced-motion guards verified.
  - **SP Clock Hold & MP Start Tick Sync**: Single-player `advanceHeldSimulation` holds `sim.tick === 0` during the 10s intro (`0` AI head start); multiplayer `intro_ready` + `intro_start` produces identical `startTick` (`0`) across host + 2 guests on both early skip-all (`reason: 'all_ready'`) and timeout fallback (`reason: 'timeout'`).
  - **100% Start-Viewport Readability**: Verified across all `21` preset maps in `MAP_CATALOG` / `PRESET_MAP_THEMES` (`66+` total spawns): every spawn has a connected `worldGraph` road link exiting the 16:9 start viewport, a lit non-abandoned scenic site outside the Yard pad, and live skyline/street signage returned by `collectVisibleSignageQuads`.
- **Headless Chrome PerfGovernor-0 Telemetry (`HeadlessChrome/158.0.0.0`, `1280×720`, `quality: 'high'`, `matchIntroMode: 'always'`, `perfGovernorEnabled: true`)**:
  - **`blackout_megaplex` (seed `7541`)**:
    - Duration: `9,789.1 ms`, `587` intro frames across `['curtain', 'highway', 'landmark', 'settle', 'unlock', 'complete']`, PerfGovernor locked at **level `0`** (`min: 0`, `max: 0`, `end: 0`).
    - `renderMs`: **`100%` (`587 / 587`) `< 16.7 ms`** — median **`1.800 ms`**, p95 **`2.500 ms`**, max **`3.500 ms`**.
    - `rAF` frame delta: **`95.91%` `<= 16.75 ms`** (60 Hz vsync at Chrome `0.1 ms` timer quantization; `84.67%` `< 16.70 ms`, `99.83%` `<= 17.50 ms`), median **`16.700 ms`**, p95 **`16.700 ms`**, max **`216.600 ms`** (single frame `idx: 0` during synchronous `startSkirmish` curtain warmup, `1.20 ms` `renderMs`), **`58.80 FPS`** avg (`60.00 FPS` steady).
    - Intro invariants: **`0` tiles explored** (`fogStart: 1672`, `fogMaxDelta: 0`), `maxTickDuringIntro: 0`, **`0` console/page errors**, final camera `(48, 334, h=48)`.
    - Live browser instant skip (`KeyboardEvent('keydown', { key: 'Space' })`): **`14.700 ms`** (`< 100 ms`), unlocking `is-match-intro` & hiding `#match-intro-overlay` immediately.
  - **`rustbasin` (seed `104729`)**:
    - Duration: `9,749.0 ms`, `585` intro frames, PerfGovernor locked at **level `0`** (`max: 0`), **`0` console/page errors**.
    - `renderMs`: **`100%` (`585 / 585`) `< 16.7 ms`** — median **`1.900 ms`**, p95 **`2.600 ms`**, max **`3.700 ms`**.
    - `rAF` frame delta: **`95.90%` `<= 16.75 ms`** (`71.79%` `< 16.70 ms`, `99.83%` `<= 20.00 ms`), median **`16.700 ms`**, p95 **`16.700 ms`**, max **`283.200 ms`** (frame `idx: 0` curtain warmup, `1.60 ms` `renderMs`), **`58.41 FPS`** avg (`60.03 FPS` steady).

### Living Maps Later — Infantry Cover Fields (`#112`)
- **Static deterministic cover fields (`src/game/map/coverFields.ts`, `sceneComposer.ts`, `mapThemes.ts`, `map.coverFields`)**:
  - A cover field is a static zone (`radius: 6.5`, `damageMult: 0.78`, i.e. `-22%` incoming damage for ground infantry, nothing for vehicles or aircraft). It adds no saved state: fields are regenerated from the map seed and have no effect with `sceneRules: false`.
  - Fields come only from the 4 ruin kits `megastructure_remnant`, `shanty_settlement`, `quarry_crusher_pit` and `sign_boneyard_lot`. Every preset carries at least one of them in `PRESET_MAP_THEMES`, so every preset has at least one field at its played seed.
  - Fields keep `0` overlap with rule anchors and hazards and stay at least `18` tiles from every spawn.
  - Fairness rule: for each spawn, take the walk distance to its nearest field; the spread `(max - min) / mean` must be `<= 0.15`. Per-player groups are kept first, then lone fields; a field that would break the band is dropped (its scene stays, without cover).
- **Combat**: cover applies to every hit except radiation. Wall cover (`0.7`) and field cover do not stack; the stronger of the two applies.
- **AI (`src/game/ai/perception.ts`, `coverTactics.ts`, `squadCommander.ts`)**: the AI only knows fields it has explored. It stages spare infantry in the nearest known field on its own side within `150` u of home (at most `6` units per field; the home reserve only uses a field within `45` u), and does not pull units while an attack wave is forming. An attack may stage in a known field `10`-`40` u from its target, on the approach. Covered enemy infantry counts as tougher (`1 / damageMult`) in its threat estimate.
- **Map tell and inspector (`groundLayers.ts`, `terrainCel.frag`, `mapObjects.ts`, `entityStats.ts`)**: an inked ring on the outer band of an explored field, which keeps road paint and hazard rings intact. Site and unit inspectors show the cover rule only when the field is explored and rules are on.
- **Audit and tests**: `mapAudit` reports `coverFieldsCount` and each spawn's walk to its nearest field (`coverFieldsWalkSpread`). The rows are checked in `tests/mapAuditCoverFields.test.js` (21 presets) and `tests/mapAuditCoverFieldsSweep.test.js` (24 procedural configs); rule, combat, AI and ring checks are in `tests/coverFieldsReview.test.js`.
- **Balance**: not measured. By owner decision the mirror-balance rows for this change are recorded as not measured; no win-rate claim is made.

---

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
