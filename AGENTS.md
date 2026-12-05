# AGENTS.md — MALFUTURE: Neon Monolith (POSTFLESH)

## Architecture & Explicit Non-Goals
- **Zero runtime npm dependencies**: `package.json` must contain `devDependencies` only (`@moreplease/glslang`, `@types/node`, `oxfmt`, `oxlint`, `typescript`, `vite`, `vitest`). The shipped browser bundle has zero runtime libraries.
- **Preserve core engine & UI**: Keep the custom WebGL2 forward MRT cel-ink + bloom + 24-point-light renderer (`src/engine/`) and direct DOM HUD (`src/ui/`). Do NOT rewrite into React, Three.js, Babylon, or Phaser.
- **Facade + submodule architecture**: `simulation.ts`, `mapGen.ts`, `renderer.ts`, and `styles/hud.css` are stable public facades backed by focused domain submodules (`src/game/sim/`, `src/game/map/`, `src/engine/render/`, `styles/hud/`). Place new logic in the relevant submodule rather than bloating facades.
- **100% strict TypeScript**: `src/` and `api/` are 100% `.ts` (0 `.js` files); `tsconfig.json` runs `strict: true`, `isolatedModules: true`, `allowJs: false`, `noEmit: true` over `src/**/*` and `api/**/*` (keeping relative ES imports ending in `.js`). Keep shared contracts in `src/game/types.ts` and keep `npm run verify:all` green.

## Module Map & Ownership Boundaries
| Directory / File | Responsibility | Key Entry Points & Submodules |
| :--- | :--- | :--- |
| `src/main.ts` | Application entry point, lifecycle, audio/render/sim loop | `index.html` `<script type="module" src="./src/main.ts">` |
| `src/game/` | 20 Hz deterministic simulation, contracts, maps, input, saves, replays, voice | `simulation.ts` (facade), `mapGen.ts` (facade), `types.ts`, `config.ts`, `entityStats.ts`, `mapObjects.ts`, `crystalSim.ts`, `pathfinding.ts`, `fogOfWar.ts`, `input.ts`, `storageManager.ts`, `storageWorker.ts`, `replayManager.ts`, `voiceCommander.ts`, `factionLore.ts` (per-faction display names, edicts, tiers, ranks, tabs, holo cues; display text only, no sim logic branches on it), `wave2Factions.ts`, `wave2MapConfig.ts`, `expansionConfig.ts`, `launchpadStack.ts` (shared Starship stack frame: mount, stage heights, catch pins, Mechazilla carriage) |
| `src/game/sim/` | Decomposed simulation domain modules (16 `.ts` files) | `economy.ts`, `harvesters.ts`, `production.ts`, `placement.ts`, `commands.ts`, `combat.ts`, `combatDamage.ts`, `weaponsAndProjectiles.ts`, `buildingsAndPowers.ts`, `repairDrones.ts`, `environmentAndFog.ts`, `cityAmbient.ts`, `propsAndCraters.ts`, `serialization.ts`, `netCommands.ts`, `netSnapshotApply.ts` |
| `src/game/map/` | Decomposed map generation & terrain modules | `constants.ts`, `worldGraph.ts`, `highwayRouter.ts`, `crossings.ts`, `presetRoadAdoption.ts`, `roadStage.ts`, `trackRouter.ts`, `networkPlanning.ts`, `utilityPlanning.ts`, `networkDressing.ts`, `propPlacement.ts`, `fields.ts`, `landUse.ts`, `sceneComposer.ts`, `sceneKits/`, `placeNames.ts`, `terrainMesh.ts`, `terrainSculpting.ts`, `roadsAndUrban.ts`, `urbanProps.ts`, `resourcesAndObjectives.ts`, `expansionFeatures.ts`, `contestedAnchors.ts` (contested relay/ruin/landmark picks, #64), `mapAudit.ts`, `procedural.ts`, `legacyMaps.ts`, `presetsCore2P.ts`, `presetsCoreMulti.ts`, `presetsWave1.ts`, `presetsWave2.ts` |
| `src/game/` (expansion) | Relics, caches/vaults, disasters, sleepers, hazards, strategy | `relicSystem.ts`, `cacheVaultSystem.ts`, `disasterSystem.ts`, `sleeperSystem.ts`, `hazardSystem.ts`, `strategySystem.ts`, `worldMechanics.ts` |
| `src/game/ai/` | 5-layer Cognitive AI 2.0 + controller facade | `ai.ts`, `perception.ts`, `influenceMap.ts`, `utilityBrain.ts`, `economicSolver.ts`, `squadCommander.ts` |
| `src/ai/` | On-device Chrome Built-in AI (`LanguageModel`, `LanguageDetector`, `Translator`) | `localAi.ts` (`LocalAiManager`, faction banter, Orbital Tactical Debrief, chat translation with offline fallbacks) |
| `src/engine/` | WebGL2 MRT/bloom/cel renderer, camera, HDR/signage, perf/wake-lock, Web Audio | `renderer.ts` (facade), `shaders.ts`, `wave2Renderer.ts`, `expansionRenderer.ts`, `gl.ts`, `math.ts`, `camera.ts`, `meshBuilder.ts`, `proceduralTextures.ts`, `htmlSignageAtlas.ts`, `perfGovernor.ts`, `wakeLock.ts`, `audio.ts`, `music.ts`, `wave2Audio.ts`, `expansionAudio.ts` |
| `src/engine/render/` | Decomposed WebGL2 pass & FX modules (14 `.ts` files) | `programsAndBuffers.ts`, `lighting.ts`, `terrainPass.ts`, `entityPass.ts`, `instancedBatches.ts`, `signagePass.ts`, `fxPass.ts`, `fxPrimitives.ts`, `fxDronesAndTraffic.ts`, `blastParticles.ts`, `particlePool.ts`, `placementOverlay.ts`, `postProcess.ts`, `iconBaker.ts` |
| `src/engine/shaders/` | External GLSL ES 3.00 shaders & shared lighting include | `*.vert`, `*.frag` (32 shaders), `commonLighting.glsl` (shared via `// @include ./commonLighting.glsl`) |
| `src/assets/` | Procedural 3D origami meshes, palettes, city props | `models.ts`, `factionBuildings.ts`, `factionUnits.ts`, `wave2Models.ts`, `expansionModels.ts`, `palette.ts`, `cityPropsWave4.ts`, `cityPropsWave5.ts`, `cityPropsWave6.ts`, `buildingScaleWave4.ts` |
| `src/ui/` | Boot splash, tactical minimap, lobby/modals, HUD, holo-comms, popovers | `bootSplash.ts`, `minimap.ts`, `hud.ts`, `hudV2.ts`, `expansionHud.ts`, `holoComms.ts`, `popoverHelpers.ts`, `dialogs.ts` |
| `src/net/` | Lockstep/snapshot P2P transport (SNAP), matchmaking, PQC, WebMCP bridge | `netSync.ts`, `p2p.ts`, `matchmaker.ts`, `pqc.ts`, `webmcp.ts` |
| `styles/` | Hand-authored modular CSS (`hud.css` cascade manifest + `hud/*.css`) | `hud.css`, `hud/{tokens,topbar,inspector,commandDock,modals,multiplayer,lobbyMaps,lobbyRosterSettings,techTree,holoComms,responsive}.css`, `loading.css`, `hudV2.css`, `expansion.css` |
| `api/` | TypeScript ESM Vercel serverless matchmaking API with native `node:crypto` NIST PQC (`ML-KEM-768` / `X25519-ML-KEM-768` + `ML-DSA-65`) | `api/matchmake.ts`, `api/_pqc.ts` |
| `assets/` | Static runtime audio (`music/`, `sfx/`) & images copied to `dist/assets/` | `loading-bg.jpg`, `og-image.png`, `favicon.svg` |
| `tools/` | Build & offline validation scripts | `verify-shaders.mjs`, `mirror-balance.mjs` (AI mirror-match balance run, `npm run balance`, not in `verify:all`) |
| `tests/` | Parallel Vitest domain & web-platform suites (`forks` pool; 24 suites) | `mapGen.test.js`, `mapGenNetwork.test.js` (world-graph roads, crossings, bridges, utility links, tracks), `mapGenScenes.test.js` (Phase 2a scene kits, land use, place names, district dressing, outskirts scatter), `mapGenRules.test.js` (Phase 2b rule anchors, contested set, tunnel portals), `mapAudit.test.js` (presets, 24-seed sweep, baseline, fixtures), `mapAuditSweep1.test.js`..`mapAuditSweep4.test.js` (200-seed procedural sweep, 50 configs per shard file), `economy.test.js`, `orbitalLaunchpad.test.js` (Starship stack, issue milestones, catches, pad loss, old saves, natural Starlink run), `combat.test.js`, `ai.test.js`, `aiBaseBrutal.test.js` / `aiBaseEasy.test.js` (full-base AI runs on the played `quadrant_megaplex` map), `aiPacing.test.js`, `netSync.test.js`, `assetsAndUi.test.js`, `audioVoice.test.js`, `shaders.test.js`, `storageReplay.test.js`, `webPlatform.test.js`, `matchmakeApi.test.js`, `reviewScreenshots.test.js`, `helpers.js`, `mapAuditShared.js` (sweep configs, shard table, per-phase row asserts), `fixtures/mapAuditBaseline.json`, `fixtures/factionLoreIssue125.json` (approved faction name tables), `fixtures/voiceMasterParse.json` (generic voice phrases recorded on master) |

## Chrome Origin Trials (`https://malfuture.com`)
- Primary production origin is `https://malfuture.com/` (301 redirects from `malfuture.cheney.dev` and `www.malfuture.com` are configured in `vercel.json`).
- All 4 Chrome Origin-Trial tokens minted for `https://malfuture.com:443` (**WebMCP**, **WebRtcSctpSnap**, **HTMLInCanvas**, and **AIPromptAPIParams**) are live in `vercel.json` via the `/(.*)` `Origin-Trial` HTTP response header (alongside `Permissions-Policy: tools=(self)` for WebMCP).
- `index.html` retains commented `<meta http-equiv="origin-trial" content="...">` slot references so local/dev origins do not log invalid `Origin-Trial` warnings.

## Core Invariants
1. **Deterministic 20 Hz simulation**: `SIM_DT = 1 / 20` inside `src/game/`. Never call `Math.random()`, `Date.now()`, or read `window`/`document` during simulation steps; use seeded PRNG (`SeededRNG`) so multiplayer and headless runs match.
2. **Snapshot & save parity**: Any new unit/building/system state must round-trip through `serializeState`/`restoreState` (`src/game/sim/serialization.ts`, re-exported by `simulation.ts`) and `packNetSnapshot`/`applyNetSnapshot` (`src/net/netSync.ts` + `src/game/sim/netSnapshotApply.ts`).
3. **Zero-cheat Fog of War**: Fair AI difficulties (`easy`, `medium`, `hard`, `brutal`) run at `1.0x` economic/build rates with no stipends and strictly scout-gated vision via `AIPerception` (`insane` resource multiplier is opt-in only).
4. **Reserve building exits & finite economy**: Production/cargo buildings reserve a 1-tile south exit apron (`hasExitApron`), `SALVAGE_SMELTER_RATE === 0` (Alloy comes from Salvage Crawlers/Relays), and Construction Yard `YARD_TIERS` gate population caps (`32 -> 56 -> 84 -> 120`).
5. **External GLSL & Vite static assets**: Shader files in `src/engine/shaders/*.{vert,frag}` are imported via `?raw` in `src/engine/shaders.ts` and resolved offline by `tools/verify-shaders.mjs` using `@moreplease/glslang` (keep `// @include ./commonLighting.glsl` syntax intact). Root `assets/` is copied to `dist/assets/` by `vite.config.js` so `./assets/music/*.mp3` and `./assets/sfx/**/*.mp3` URLs stay intact. Helper modules in `api/` must be `_`-prefixed (`api/_pqc.ts`) so Vercel only exposes `api/matchmake.ts` as `/api/matchmake`.

## TypeScript Contracts
- `src/game/types.ts` defines core shared types (`FactionId`, `MapId`, `UnitStats`, `BuildingStats`, `MapObjectDef`, `NetSnapshot`, `NetCommand`, `GameState`, etc.).
- All `src/**/*.ts` modules are compiled under `strict: true`, `isolatedModules: true`, `allowJs: false` (keeping relative ES import specifiers ending in `.js` for TypeScript/Vite/Vitest compatibility).

## Verification Commands
- **Full verification gate**: `npm run verify:all` (`typecheck && lint && format:check && verify:shaders && test && build`)
- **TypeScript check**: `npm run typecheck` (`tsc --noEmit`)
- **GLSL WebGL2 validation**: `npm run verify:shaders` (`node tools/verify-shaders.mjs`)
- **Lint & format**: `npm run lint` (`oxlint`), `npm run format:check`, `npm run format`
- **All unit/sim/shader suites (parallel)**: `npm run test` (or `npx vitest run tests/<suite>.test.js` for a single suite)
- **AI mirror-match balance (slow, not in verify:all)**: `npm run balance` (`node tools/mirror-balance.mjs`; `-- --quick` for 7 presets)
- **Production build & preview**: `npm run build` (`vite build` -> `dist/`), `npm run dev` / `npm run preview`

## Cross-Cutting Checklists
- **New unit or building**: Register typed stats in `src/game/config.ts` (or `wave2Factions.ts`), update `src/game/types.ts` if new fields/enums are introduced, add 3D geometry in `src/assets/`, add inspector metadata/modifiers in `src/game/entityStats.ts`, add a lore entry (name, short, desc) for the new id to all five factions in `src/game/factionLore.ts`, handle command/snapshot sync in `src/net/netSync.ts` + `src/game/sim/netCommands.ts` / `netSnapshotApply.ts`, and add tests in `tests/`.
- **New map object or visual effect**: Add GLSL/pass support in `src/engine/shaders/` + `src/engine/render/`, discovery/inspector badge metadata in `src/game/mapObjects.ts`, minimap glyph in `src/ui/minimap.ts`, and tests in `tests/assetsAndUi.test.js` / `tests/shaders.test.js`.
- **Stylesheet edits**: Edit domain sheets under `styles/hud/*.css` (`tokens.css` -> `responsive.css`); keep `styles/hud.css` as the ordered `@import` manifest.
