# AGENTS.md — MALFUTURE: Neon Monolith

## Architecture & Explicit Non-Goals
- **Zero runtime npm dependencies**: `package.json` must contain `devDependencies` only (`vite`, `vitest`, `oxlint`, `oxfmt`). The shipped browser bundle has zero runtime libraries.
- **Preserve core engine & UI**: Keep the custom WebGL2 deferred cel-ink + bloom + 24-point-light renderer (`src/engine/`) and direct DOM HUD (`src/ui/`). Do NOT rewrite into React, Three.js, Babylon, or Phaser.
- **Incremental modernization**: Land changes incrementally while keeping `npm run verify:all` green.

## Module Map & Ownership Boundaries
| Directory | Responsibility | Key Entry Points |
| :--- | :--- | :--- |
| `src/game/` | 20 Hz simulation, economy, combat, maps, input | `simulation.js`, `config.js`, `mapGen.js`, `crystalSim.js`, `pathfinding.js`, `fogOfWar.js`, `entityStats.js`, `mapObjects.js`, `input.js` |
| `src/game/` (expansion) | Relics, caches/vaults, disasters, sleepers, hazards, strategy, world mechanics | `relicSystem.js`, `cacheVaultSystem.js`, `disasterSystem.js`, `sleeperSystem.js`, `hazardSystem.js`, `strategySystem.js`, `worldMechanics.js` |
| `src/game/ai/` | 5-layer Cognitive AI 2.0 + controller facade | `ai.js`, `perception.js`, `influenceMap.js`, `utilityBrain.js`, `economicSolver.js`, `squadCommander.js` |
| `src/engine/` | WebGL2 MRT/bloom/cel renderer, GLSL shaders, camera, Web Audio + 57-track OST | `renderer.js`, `wave2Renderer.js`, `expansionRenderer.js`, `shaders.js`, `gl.js`, `math.js`, `camera.js`, `audio.js`, `music.js` |
| `src/assets/` | Procedural 3D origami meshes, palettes, city props | `models.js`, `factionBuildings.js`, `factionUnits.js`, `wave2Models.js`, `expansionModels.js`, `palette.js`, `cityPropsWave4.js`, `cityPropsWave5.js` |
| `src/ui/` | Boot splash, tactical minimap, lobby/modals, HUD v1/v2 & inspector | `bootSplash.js`, `minimap.js`, `hud.js`, `hudV2.js`, `expansionHud.js`, `dialogs.js` |
| `src/net/` | Lockstep/snapshot P2P transport & matchmaking client | `netSync.js`, `p2p.js`, `matchmaker.js` |
| `styles/` | Hand-authored modular stylesheets | `loading.css`, `hud.css`, `hudV2.css`, `expansion.css` |
| `api/` | CommonJS Vercel serverless matchmaking API (`api/package.json` sets `"type": "commonjs"`) | `api/matchmake.js` |
| `assets/` | Static runtime audio (`music/`, `sfx/`) & images copied to `dist/assets/` by Vite | `loading-bg.jpg`, `og-image.png`, `favicon.svg` |
| `tests/` | Parallel Vitest domain suites (`forks` pool) | `mapGen.test.js`, `economy.test.js`, `combat.test.js`, `ai.test.js`, `netSync.test.js`, `assetsAndUi.test.js` |

## Core Invariants
1. **Deterministic 20 Hz simulation**: `SIM_DT = 1 / 20` inside `src/game/`. Never call `Math.random()`, `Date.now()`, or read `window`/`document` during simulation steps; use seeded PRNG (`SeededRNG`) so multiplayer and headless runs match.
2. **Snapshot & save parity**: Any new unit/building/system state must round-trip through `serializeState`/`restoreState` in `src/game/simulation.js` and `packNetSnapshot`/`applyNetSnapshot` in `src/net/netSync.js`.
3. **Zero-cheat Fog of War**: Fair AI difficulties (`easy`, `medium`, `hard`, `brutal`) run at `1.0x` economic/build rates with no stipends and strictly scout-gated vision via `AIPerception` (`insane` resource multiplier is opt-in only).
4. **Reserve building exits & finite economy**: Production/cargo buildings reserve a 1-tile south exit apron (`hasExitApron`), `SALVAGE_SMELTER_RATE === 0` (Alloy comes from Salvage Crawlers/Relays), and Construction Yard `YARD_TIERS` gate population caps (`32 -> 56 -> 84 -> 120`).
5. **Static runtime URLs & CommonJS API**: Root `assets/` is copied to `dist/assets/` by `vite.config.js` so runtime `./assets/music/*.mp3` and `./assets/sfx/**/*.mp3` URLs stay intact. Keep `api/package.json` as `"type": "commonjs"`.

## Verification Commands
- **Full gate**: `npm run verify:all` (`oxlint && oxfmt --check && vitest run && vite build`)
- **Fast lint & format**: `npm run lint`, `npm run format:check`, `npm run format`
- **All unit/sim suites (parallel)**: `npm run test` (or `node tools/verify-sim.mjs`)
- **Single domain suite**: `npx vitest run tests/economy.test.js` (also `mapGen`, `combat`, `ai`, `netSync`, `assetsAndUi`)
- **Production build & preview**: `npm run build` (`vite build` -> `dist/`), `npm run dev` / `npm run preview`

## Cross-Cutting Checklists
- **New unit or building**: Register stats in `src/game/config.js` (or `wave2Factions.js`), add 3D geometry in `src/assets/`, add inspector metadata/modifiers in `src/game/entityStats.js`, handle command/snapshot sync in `src/net/netSync.js` if new commands are added, and add tests in `tests/`.
- **New map object or visual effect**: Add SDF/FX support in `src/engine/`, discovery/inspector badge metadata in `src/game/mapObjects.js`, minimap glyph in `src/ui/minimap.js`, and tests in `tests/assetsAndUi.test.js`.
