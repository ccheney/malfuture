# POSTFLESH — Global Project Status & Decision Log

**Genre**: Cyberpunk Comic-Book / Graphic-Novel Real-Time Strategy (RTS)  
**Platform**: Zero-dependency Browser WebGL2 + ES Modules + Web Audio API  
**Core Fantasy**: Harvesting dangerous, self-replicating **Vitrix** crystal fields while building bases, managing power & silos, and fighting rival factions across toxic industrial valleys.

---

## Phase Progress

- [x] **Phase 0**: Workspace setup & FAL MCP check (`fal` returned `balance_exhausted`; pivoted to built-in `image-generator` per plan)
- [x] **Phase 1**: Research, Locked References & Design Bible (`STATUS.md`, `docs/RESEARCH.md`, `docs/DESIGN_BIBLE.md`, `docs/MOTION_SPEC.md`, `docs/references/`)
- [ ] **Phase 2**: Core Foundation (`tools/serve.mjs`, `src/engine/math.js`, `src/assets/palette.js`, `src/game/config.js`) + 4 Parallel Builder Subagents
- [ ] **Phase 3**: Integration + Headless Sim Verification + Live Browser QA + Round 1 Critic Loop
- [ ] **Phase 4**: Round 2 Targeted Fixes, Polish & Final Verification

---

## Locked Architecture & Conventions

- **Coordinate System**: Right-handed Y-up (`X` East, `Y` Up, `Z` South). `TILE_SIZE = 2.0`. Map = `80 × 80` tiles (`160 × 160` world units).
- **Camera**: ~48° pitch, 45° yaw, 34° FOV classic RTS perspective (`Q`/`E` ±20° yaw nudge, `R` reset, clamped height `22..58`).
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

---

## Round Log

*(Updated after Round 1 & Round 2 verification and critic reviews.)*
