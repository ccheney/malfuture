# Development & Deployment Runbook

This runbook covers local development, verification gates, architecture overview, and web deployment for MALFUTURE. For native desktop app releases and signed updates, see [desktop-release-runbook.md](desktop-release-runbook.md).

## Repository layout

`package.json` contains `devDependencies` only (`@moreplease/glslang`, `@tauri-apps/cli`, `@types/node`, `jscpd`, `protobufjs` for benchmarks, `typescript`, `vite` aliased to `@voidzero-dev/vite-plus-core`, and `vite-plus`). The shipped browser bundle has zero runtime libraries. Source code and tests under `src/`, `api/`, `tests/`, `middleware.ts`, and `vite.config.ts` compile as strict TypeScript (`strict: true`, `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `allowJs: false`).

| Path | Contents |
| --- | --- |
| `src/main.ts` | Application boot, game loop, settings, autosave, and `window.__MALFUTURE__` bridge |
| `src/game/` | 20 Hz simulation facade (`simulation.ts`), `sim/` modules, map generator (`map/`), Cognitive AI (`ai/`), mode directors, input, replays, voice commander |
| `src/i18n/` | Zero-dependency i18n engine, 8 launch locales (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`, `uk`), CLDR plurals, voice grammars, build-time HTML localizer |
| `src/engine/` | WebGL2 MRT renderer facade (`renderer.ts`), `render/` pass modules, 39 GLSL ES 3.00 shaders (`shaders/`), camera, audio/vocoder, music, perf governor |
| `src/assets/` | Procedural 3D building, unit, and city prop geometry plus faction palettes |
| `src/ui/` | Direct-DOM HUD, lobby setup, map browser, tech tree, minimap, dialogs, update notices, keybind store |
| `src/net/` | WebRTC P2P transport, SNAP/snapshot sync, matchmaking client, browser WebCrypto PQC, Tauri bridge, WebMCP bridge |
| `src/ai/` | On-device Chrome Built-in AI manager and deterministic offline fallbacks |
| `src-tauri/` | Tauri v2 native desktop app, multilingual releases and optional local language configs, signed auto-updater |
| `styles/` | Hand-authored modular CSS (`hud.css` manifest importing `hud/*.css`) |
| `api/` | Five Vercel TypeScript serverless endpoints (`signal.ts`, `matchmake.ts`, `replays.ts`, `replay-page.ts`, `replay-og.ts`) and `_`-prefixed helpers |
| `middleware.ts` | Zero-dependency Vercel Edge Routing Middleware for `Accept-Language` / `?lang=` localized HTML & manifest delivery |
| `assets/` | Static runtime audio (`music/`, `sfx/`, `sfx/voices/<locale>/`), fonts, posters, portraits, localized OG cards (`og/`) |
| `tests/` | TypeScript Vite+ test suites covering simulation, maps, AI, shaders, UI, i18n, PQC, signaling, networking, replays, and WebMCP |
| `tools/` | Offline GLSL validator (`verify-shaders.mjs`), AI mirror-balance runner, multilingual desktop release tooling, voice splitting, screenshot capture |

See the [performance study](performance.md) and [WebRTC codec comparison](multiplayer-performance.md) for reproducible benchmarks and version checks.

## Local development and verification

Prerequisites: [asdf-vm](https://asdf-vm.com/) managing Bun (pinned in `.tool-versions`).

```bash
bun install
bun run dev
```

Run the full verification gate:

```bash
bun run verify:all
cargo test --manifest-path src-tauri/Cargo.toml
```

### Local sandbox

Run `bun run sandbox` to start a loopback-only dev server and open the editor. With `bun run dev` already running, open `/sandbox.html` on localhost. The production build excludes this page. The sandbox runs a fresh, silent simulation in memory with no multiplayer, recording or saves. Reloading, loading a map or rerolling clears your edits.

- Choose a preset and **Load map**, or choose **Custom procedural** to set the theme, spawn count, resources, city density, water and seed. **Reroll** gives the current settings a new seed.
- Choose a portrait to control that faction. **Place base** adds a tier-four yard, a droid, a tank and an engineer. Select an item and click repeatedly to place more. The search field matches display names and internal IDs.
- Every faction has full vision and all research. Placement is free and instant. Props with game collision and damage rules keep those rules. Scenery such as a train or a supply pod is decorative. The Resources tab places harvestable crystals and scrap.
- **Erase** removes individual objects. Right-click or press Escape to return to **Command**, then select units and right-click to give orders. Use WASD, the wheel, middle drag, the minimap and **Full map** to move around.
- **Run** or Space starts and pauses the simulation. **Step** advances one tick. Factions fight automatically in range, with no AI commanders or victory conditions.

### Commands (`package.json`)

| Command | Action |
| --- | --- |
| `bun run check` | Run unified `vp check` (format, Oxlint, and type-aware TypeScript checking) |
| `bun run typecheck` | Run `vp check --no-fmt --no-lint` across `src/`, `api/`, `tests/`, `middleware.ts`, and `vite.config.ts` |
| `bun run lint` | Lint with `vp lint` (Oxlint) |
| `bun run format` / `bun run format:check` | Format or verify formatting with `vp fmt` (Oxfmt) |
| `bun run verify:shaders` | Compile and validate all 39 GLSL ES 3.00 shaders offline with `@moreplease/glslang` |
| `bun run cpd` | Detect copy-paste duplication with `jscpd` (`ai` reporter, `.jscpd.json`) |
| `bun run test` | Run all TypeScript Vite+ test suites in `tests/` (`vp test --reporter=agent`) |
| `bun run build` / `bun run preview` | Build production web bundle into `dist/` (including `dist/_i18n/<locale>/`) and preview locally |
| `bun run balance` | Run offline headless AI mirror-match balance checks (`bun tools/mirror-balance.mjs`) |
| `bun tools/measure-ai.mjs` | Spectate six Brutal AIs for up to 40 game minutes and report economy, production, raids and tick costs |
| `node tools/measure-gameplay.mjs fronts --live --frames 840` | Run three simultaneous battles in Chrome with the normal frame clock and automatic graphics relief |
| `node tools/measure-render.mjs helios_commons --battlefronts` | Profile terrain uploads and renderer CPU and GPU time during a 504-unit stress test |
| `bun run tauri:dev` / `bun run tauri:build` | Run or package the native Tauri v2 desktop app (`src-tauri/`) |
| `bun run tauri:build:locale <locale>` | Build a single-language desktop bundle for local testing (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`, `uk`) |

### Checking AI pacing and large battles

Use ordinary starts to measure how much an AI can produce. The following runs use the same 20 Hz simulation as the game.

```bash
bun tools/measure-ai.mjs --difficulty hard --seed 1337
bun tools/measure-ai.mjs --map six_sector_ring --difficulty hard --random --idle --seed 31781
bun tools/measure-ai.mjs --difficulty brutal --random --seed 73099 --ticks 72000
```

The default lineup includes all five factions. `--random` draws a reproducible lineup without advancing the simulation’s random stream. `--idle` leaves the first seat under human control with no orders. The other runs use an observer so the game can continue after the first seat falls.

Compare matching five-minute checkpoints on the same engine and seed.

- `homeScrapMined` counts only the starting owner’s crawlers, even if a rival later empties that pile. `maxTier` records completed building upgrades. `paidResearchSec` records when commanders ordered research. `researchSec` records when bonuses became active, including free vault discoveries.
- `trained` counts completed production, including twin spawns, and excludes starting troops, reinforcements, decoys and troops leaving garrisons. `pressureSeconds` counts one-second samples when at least five ground-capable combatants were within 40 world units of the same live enemy starting yard. Use `firstYardHitSec`, `yardLostSec` and structure losses to check actual damage.
- `corePickups` and `coresDelivered` count successful transfers. `siteCaptures` and `peakSites` sample spire ownership each second. `contestedSiteSeconds` sums seconds per spire with ground-capable troops from at least two opponents within 16 world units. Two simultaneous fights can contribute two seconds in one sample.

For performance tests, `bun tools/measure-ai.mjs --stress --ticks 2400` adds 80 units per team, including armor, artillery, aircraft and drone carriers. Compare step times against the 50 ms simulation budget. Use the Chrome commands above to measure rendering separately. The live run reports frame intervals and counts at relief levels 0 through 4. Without `--live`, the driver supplies fixed 60 Hz timestamps and disables relief for repeatable comparisons. Repeat runs on the same machine and engine. Changes in AI decisions can change the number of surviving units and the amount of work per frame.

For a sustained load, run `node tools/measure-gameplay.mjs fronts --live --sustain --frames 7200`. Every five game seconds the driver restores each surviving side to 80 armed units. The report includes the minimum and maximum unit count and the number of reinforcements. These synthetic troops are only for performance testing.

Use `reliefChanges` to see whether a level change came from CPU pressure or frame timing. `frameInterval` includes the entire run after the first sample. `intervalAfterBatch` and `intervalBetweenBatches` separate intervals immediately following reinforcements from other intervals. `reinforcementBatch` measures the synthetic deployment work itself, outside the game’s frame callback. Set `CHROME_BIN` to compare on the same browser build.

## Web deployment (Vercel)

Production builds deploy to Vercel (`vercel.json`) with `bun run build` outputting static assets + pre-rendered per-locale HTML/manifests (`dist/_i18n/<locale>/`) to `dist/`, routed by `middleware.ts` via `Accept-Language` and `?lang=` with `Vary: Accept-Language`.

Five serverless API routes power online features: `/api/signal`, `/api/matchmake`, `/api/replays`, `/api/replay-page` (rewritten from `/r/:id`), and `/api/replay-og`. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (and optionally `REPLAY_ADMIN_TOKEN`) to enable hosted signaling, public matchmaking, and `/r/:id` replay sharing; without Redis, client-side `.malfreplay` import/export, same-origin `BroadcastChannel`, and manual SDP token exchange continue working normally.

Production HTTP headers in `vercel.json` serve the Chrome Origin Trial tokens for `https://malfuture.com` (`WebMCP`, `WebRtcSctpSnap`, `HTMLInCanvas`, and `AIPromptAPIParams`) along with `Permissions-Policy: tools=(self)`.

After changing a sound or picture under `assets/`, run `bun run assets:versions`. It lists the new content hashes in `vercel.json`, so browsers may keep those files for a year. A release only lets browsers keep its own versions: a page from another release always has its files checked again. A test fails if the list is out of date; deploying one would only cost players the extra checks.
