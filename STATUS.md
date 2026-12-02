# POSTFLESH — Global Project Status & Decision Log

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

---

## Locked Architecture & Conventions

- **Coordinate System**: Right-handed Y-up (`X` East, `Y` Up, `Z` South). `TILE_SIZE = 2.0`. Map = `144 × 144` tiles (`288 × 288` world units).
- **Camera**: ~48° pitch, 45° yaw, 34° FOV classic RTS perspective (`Q`/`E` ±20° yaw nudge, `R` reset, height `22..72`, `far = 300`).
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

---

## How to Run
```bash
node tools/serve.mjs
# Open http://127.0.0.1:4173/ (or http://127.0.0.1:4173/tools/mesh-preview.html for 3D Mesh Lab)
```
Verify headless simulation anytime:
```bash
node tools/verify-sim.mjs
```
