# AGENTS.md — MALFUTURE: Neon Monolith (POSTFLESH)

## Architecture & Explicit Non-Goals
- **Zero runtime npm dependencies**: `package.json` must contain `devDependencies` only (`@moreplease/glslang`, `@types/node`, `oxfmt`, `oxlint`, `typescript`, `vite`, `vitest`). The shipped browser bundle has zero runtime libraries.
- **Preserve core engine & UI**: Keep the custom WebGL2 deferred cel-ink + bloom + 24-point-light renderer (`src/engine/`) and direct DOM HUD (`src/ui/`). Do NOT rewrite into React, Three.js, Babylon, or Phaser.
- **Facade + submodule architecture**: `simulation.js`, `mapGen.js`, `renderer.js`, and `styles/hud.css` are stable public facades backed by focused domain submodules (`src/game/sim/`, `src/game/map/`, `src/engine/render/`, `styles/hud/`). Place new logic in the relevant submodule rather than bloating facades.
- **Incremental TypeScript**: `tsconfig.json` runs `strict: true`, `allowJs: true`, `checkJs: false`, `noEmit: true`. Keep shared types in `src/game/types.ts` and migrate shared data/contracts incrementally while keeping `npm run verify:all` green.

## Module Map & Ownership Boundaries
| Directory / File | Responsibility | Key Entry Points & Submodules |
| :--- | :--- | :--- |
| `src/game/` | 20 Hz deterministic simulation, contracts, maps, input, saves, replays, voice | `simulation.js` (facade), `mapGen.js` (facade), `types.ts`, `config.ts`, `entityStats.ts`, `mapObjects.ts`, `crystalSim.js`, `pathfinding.js`, `fogOfWar.js`, `input.js`, `storageManager.js`, `storageWorker.js`, `replayManager.js`, `voiceCommander.js`, `wave2Factions.js`, `wave2MapConfig.js`, `expansionConfig.js` |
| `src/game/sim/` | Decomposed simulation domain modules (16 files) | `economy.js`, `harvesters.js`, `production.js`, `placement.js`, `commands.js`, `combat.js`, `combatDamage.js`, `weaponsAndProjectiles.js`, `buildingsAndPowers.js`, `repairDrones.js`, `environmentAndFog.js`, `cityAmbient.js`, `propsAndCraters.js`, `serialization.js`, `netCommands.js`, `netSnapshotApply.js` |
| `src/game/map/` | Decomposed map generation & terrain modules (13 files) | `constants.js`, `terrainMesh.js`, `terrainSculpting.js`, `roadsAndUrban.js`, `urbanProps.js`, `resourcesAndObjectives.js`, `expansionFeatures.js`, `procedural.js`, `legacyMaps.js`, `presetsCore2P.js`, `presetsCoreMulti.js`, `presetsWave1.js`, `presetsWave2.js` |
| `src/game/` (expansion) | Relics, caches/vaults, disasters, sleepers, hazards, strategy | `relicSystem.js`, `cacheVaultSystem.js`, `disasterSystem.js`, `sleeperSystem.js`, `hazardSystem.js`, `strategySystem.js`, `worldMechanics.js` |
| `src/game/ai/` | 5-layer Cognitive AI 2.0 + controller facade | `ai.js`, `perception.js`, `influenceMap.js`, `utilityBrain.js`, `economicSolver.js`, `squadCommander.js` |
| `src/ai/` | On-device Chrome Built-in AI (`LanguageModel`, `LanguageDetector`, `Translator`) | `localAi.js` (`LocalAiManager`, faction banter, Orbital Tactical Debrief, chat translation with offline fallbacks) |
| `src/engine/` | WebGL2 MRT/bloom/cel renderer, camera, HDR/signage, perf/wake-lock, Web Audio | `renderer.js` (facade), `shaders.js`, `wave2Renderer.js`, `expansionRenderer.js`, `gl.js`, `math.js`, `camera.js`, `meshBuilder.js`, `proceduralTextures.js`, `htmlSignageAtlas.js`, `perfGovernor.js`, `wakeLock.js`, `audio.js`, `music.js`, `wave2Audio.js`, `expansionAudio.js` |
| `src/engine/render/` | Decomposed WebGL2 pass & FX modules (14 files) | `programsAndBuffers.js`, `lighting.js`, `terrainPass.js`, `entityPass.js`, `instancedBatches.js`, `signagePass.js`, `fxPass.js`, `fxPrimitives.js`, `fxDronesAndTraffic.js`, `blastParticles.js`, `particlePool.js`, `placementOverlay.js`, `postProcess.js`, `iconBaker.js` |
| `src/engine/shaders/` | External GLSL ES 3.00 shaders & shared lighting include | `*.vert`, `*.frag` (25 shaders), `commonLighting.glsl` (shared via `// @include ./commonLighting.glsl`) |
| `src/assets/` | Procedural 3D origami meshes, palettes, city props | `models.js`, `factionBuildings.js`, `factionUnits.js`, `wave2Models.js`, `expansionModels.js`, `palette.js`, `cityPropsWave4.js`, `cityPropsWave5.js` |
| `src/ui/` | Boot splash, tactical minimap, lobby/modals, HUD, holo-comms, popovers | `bootSplash.js`, `minimap.js`, `hud.js`, `hudV2.js`, `expansionHud.js`, `holoComms.js`, `popoverHelpers.js`, `dialogs.js` |
| `src/net/` | Lockstep/snapshot P2P transport (SNAP), matchmaking, WebMCP bridge | `netSync.ts`, `p2p.js`, `matchmaker.js`, `webmcp.js` |
| `styles/` | Hand-authored modular CSS (`hud.css` cascade manifest + `hud/*.css`) | `hud.css`, `hud/{tokens,topbar,inspector,commandDock,modals,multiplayer,lobbyMaps,lobbyRosterSettings,techTree,holoComms,responsive}.css`, `loading.css`, `hudV2.css`, `expansion.css` |
| `api/` | CommonJS Vercel serverless matchmaking API (`"type": "commonjs"`) | `api/matchmake.js`, `api/package.json` |
| `assets/` | Static runtime audio (`music/`, `sfx/`) & images copied to `dist/assets/` | `loading-bg.jpg`, `og-image.png`, `favicon.svg` |
| `tools/` | Build & offline validation scripts | `verify-shaders.mjs` |
| `tests/` | Parallel Vitest domain & web-platform suites (`forks` pool) | `mapGen.test.js`, `economy.test.js`, `combat.test.js`, `ai.test.js`, `aiPacing.test.js`, `netSync.test.js`, `assetsAndUi.test.js`, `shaders.test.js`, `storageReplay.test.js`, `helpers.js` |

## Chrome Origin Trials (`https://malfuture.com`)
- Primary production origin is `https://malfuture.com/` (301 redirects from `malfuture.cheney.dev` and `www.malfuture.com` are configured in `vercel.json`).
- `index.html` reserves commented `<meta http-equiv="origin-trial" content="...">` slots for **WebMCP** (`document.modelContext`), **WebRTC SNAP** (`a=sctp-init`), and **HTML-in-Canvas** (`content="drawable"` + `gl.texElementSubImage2D`). Keep these slots commented out until valid tokens minted for `https://malfuture.com` are ready so Chromium does not log invalid `Origin-Trial` warnings.

## Core Invariants
1. **Deterministic 20 Hz simulation**: `SIM_DT = 1 / 20` inside `src/game/`. Never call `Math.random()`, `Date.now()`, or read `window`/`document` during simulation steps; use seeded PRNG (`SeededRNG`) so multiplayer and headless runs match.
2. **Snapshot & save parity**: Any new unit/building/system state must round-trip through `serializeState`/`restoreState` (`src/game/sim/serialization.js`, re-exported by `simulation.js`) and `packNetSnapshot`/`applyNetSnapshot` (`src/net/netSync.ts` + `src/game/sim/netSnapshotApply.js`).
3. **Zero-cheat Fog of War**: Fair AI difficulties (`easy`, `medium`, `hard`, `brutal`) run at `1.0x` economic/build rates with no stipends and strictly scout-gated vision via `AIPerception` (`insane` resource multiplier is opt-in only).
4. **Reserve building exits & finite economy**: Production/cargo buildings reserve a 1-tile south exit apron (`hasExitApron`), `SALVAGE_SMELTER_RATE === 0` (Alloy comes from Salvage Crawlers/Relays), and Construction Yard `YARD_TIERS` gate population caps (`32 -> 56 -> 84 -> 120`).
5. **External GLSL & Vite static assets**: Shader files in `src/engine/shaders/*.{vert,frag}` are imported via `?raw` in `src/engine/shaders.js` and resolved offline by `tools/verify-shaders.mjs` using `@moreplease/glslang` (keep `// @include ./commonLighting.glsl` syntax intact). Root `assets/` is copied to `dist/assets/` by `vite.config.js` so `./assets/music/*.mp3` and `./assets/sfx/**/*.mp3` URLs stay intact. Keep `api/package.json` as `"type": "commonjs"`.

## TypeScript Contracts
- `src/game/types.ts` defines core shared types (`FactionId`, `MapId`, `UnitStats`, `BuildingStats`, `MapObjectDef`, `NetSnapshot`, `NetCommand`, `GameState`, etc.).
- `src/game/config.ts`, `src/game/entityStats.ts`, `src/game/mapObjects.ts`, and `src/net/netSync.ts` are strict `.ts` modules consumed across JS and TS via Vite/Vitest; keep JS modules typed cleanly at boundaries via JSDoc `@typedef` / `@param` referencing `types.ts` where helpful.

## Verification Commands
- **Full verification gate**: `npm run verify:all` (`typecheck && lint && format:check && verify:shaders && test && build`)
- **TypeScript check**: `npm run typecheck` (`tsc --noEmit`)
- **GLSL WebGL2 validation**: `npm run verify:shaders` (`node tools/verify-shaders.mjs`)
- **Lint & format**: `npm run lint` (`oxlint`), `npm run format:check`, `npm run format`
- **All unit/sim/shader suites (parallel)**: `npm run test` (or `npx vitest run tests/<suite>.test.js` for a single suite)
- **Production build & preview**: `npm run build` (`vite build` -> `dist/`), `npm run dev` / `npm run preview`

## Cross-Cutting Checklists
- **New unit or building**: Register typed stats in `src/game/config.ts` (or `wave2Factions.js`), update `src/game/types.ts` if new fields/enums are introduced, add 3D geometry in `src/assets/`, add inspector metadata/modifiers in `src/game/entityStats.ts`, handle command/snapshot sync in `src/net/netSync.ts` + `src/game/sim/netCommands.js` / `netSnapshotApply.js`, and add tests in `tests/`.
- **New map object or visual effect**: Add GLSL/pass support in `src/engine/shaders/` + `src/engine/render/`, discovery/inspector badge metadata in `src/game/mapObjects.ts`, minimap glyph in `src/ui/minimap.js`, and tests in `tests/assetsAndUi.test.js` / `tests/shaders.test.js`.
- **Stylesheet edits**: Edit domain sheets under `styles/hud/*.css` (`tokens.css` -> `responsive.css`); keep `styles/hud.css` as the ordered `@import` manifest.
