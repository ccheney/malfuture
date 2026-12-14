# Development & Deployment Runbook

This runbook covers local development, verification gates, architecture overview, and web deployment for MALFUTURE. For native desktop app releases and signed updates, see [desktop-release-runbook.md](desktop-release-runbook.md).

## Repository layout

`package.json` contains `devDependencies` only (`@moreplease/glslang`, `@tauri-apps/cli`, `@types/node`, `jscpd`, `protobufjs` for benchmarks, `typescript`, `vite` aliased to `@voidzero-dev/vite-plus-core`, and `vite-plus`). The shipped browser bundle has zero runtime libraries. Source code and tests under `src/`, `api/`, `tests/`, `middleware.ts`, and `vite.config.ts` compile as strict TypeScript (`strict: true`, `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `allowJs: false`).

| Path | Contents |
| --- | --- |
| `src/main.ts` | Application boot, game loop, settings, autosave, and `window.__MALFUTURE__` bridge |
| `src/game/` | 20 Hz simulation facade (`simulation.ts`), `sim/` modules, map generator (`map/`), Cognitive AI (`ai/`), mode directors, input, replays, voice commander |
| `src/i18n/` | Zero-dependency i18n engine, 7 launch locales (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`), CLDR plurals, voice grammars, build-time HTML localizer |
| `src/engine/` | WebGL2 MRT renderer facade (`renderer.ts`), `render/` pass modules, 32 GLSL ES 3.00 shaders (`shaders/`), camera, audio/vocoder, music, perf governor |
| `src/assets/` | Procedural 3D building, unit, and city prop geometry plus faction palettes |
| `src/ui/` | Direct-DOM HUD, lobby setup, map browser, tech tree, minimap, dialogs, update notices, keybind store |
| `src/net/` | WebRTC P2P transport, SNAP/snapshot sync, matchmaking client, browser WebCrypto PQC, Tauri bridge, WebMCP bridge |
| `src/ai/` | On-device Chrome Built-in AI manager and deterministic offline fallbacks |
| `src-tauri/` | Tauri v2 native desktop app, per-locale configs (`locales/tauri.<locale>.conf.json`), signed auto-updater |
| `styles/` | Hand-authored modular CSS (`hud.css` manifest importing `hud/*.css`) |
| `api/` | Five Vercel TypeScript serverless endpoints (`signal.ts`, `matchmake.ts`, `replays.ts`, `replay-page.ts`, `replay-og.ts`) and `_`-prefixed helpers |
| `middleware.ts` | Zero-dependency Vercel Edge Routing Middleware for `Accept-Language` / `?lang=` localized HTML & manifest delivery |
| `assets/` | Static runtime audio (`music/`, `sfx/`, `sfx/voices/<locale>/`), fonts, posters, portraits, localized OG cards (`og/`) |
| `tests/` | TypeScript Vite+ test suites covering simulation, maps, AI, shaders, UI, i18n, PQC, signaling, networking, replays, and WebMCP |
| `tools/` | Offline GLSL validator (`verify-shaders.mjs`), AI mirror-balance runner, per-locale Tauri build/staging scripts, voice splitting, screenshot capture |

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

#### Model viewer

Open `/sandbox.html#models` or switch from **Map** to **Models**. Switching pauses the simulation and keeps the current map edits. Choose a character, unit, building, prop or resource. The faction selector changes unit and building variants. Drag to orbit, use the wheel to zoom, and Shift-drag or right-drag to pan. **Portrait** frames the character’s head and shoulders. **Turntable** rotates the camera around a static pose.

The viewer fits all parts of a character to the camera. Character parts share an origin, face +Z and use Y up. The renderer keeps cel shading, shadows, bloom and ink. Models and Scene use a neutral mask in place of map-scale crosshatching. Characters and Scene are available after a local import and stay outside skirmish and multiplayer.

#### Private Genesis 9 preview

With Python 3, NumPy and SciPy installed, run `bun run import:genesis` using the manual **Genesis 9 Starter Essentials 1 of 3** ZIP from your Daz product library. The converter defaults to `~/Downloads/IM00086958-01_Genesis9StarterEssentials1Of3.zip` and accepts an alternative archive path as its first argument. It reads the DSF data in place, so this workflow does not need Daz Studio.

Open or refresh `/sandbox.html#models` on the local dev server. **June** opens first in a blue hoodie. **Mara** wears a copper ponytail, a knotted tee and a pleated skirt. **Sol** has a blonde braid and green sportswear. **Genesis 9** wears the studio's bob, harness and boots. **Genesis 9 · Pixie** shows the included hairstyle. The latter two share the same Base Feminine head and body, fitted Daz shirt and shorts, a relaxed shoulder pose and the game's vertex colors, cel lighting and outlines. Rerun the import after a preview format change. The converter bakes the shape and pose and approximates strand hair and transparent cards. It does not import Iray materials, animation, or editable morphs.

Only the local developer's cache at `~/.cache/malfuture/genesis9.bin` contains converted geometry. Delete that file and refresh to remove the preview. Keep the source ZIP and cache private. The Vite dev route checks the loopback client, host and same-origin fetch header. Production builds contain neither the route nor the asset.

#### Scene rehearsal

Open `/sandbox.html#scene` for **Vitrix Hall**, a silent 26-second test with the two standing Genesis variants. The rehearsal uses approximate joint and facial deformations on private copies of the meshes. The transcript and shot list in `src/dev/sandbox/scenes/hall.ts` use seconds from the same clock. Select a line to jump to it. Space pauses or plays, the arrow keys step at 24 fps, and Home and End go to the limits. **Cinema** hides the controls. Click the picture or press Escape to return. **Wide** holds a steady camera. Reduced motion starts paused in that view.

The demonstration is independent of campaign progress and does not issue game commands. Treat the dialogue as a rehearsal script. The story connection and localized text still need to be authored for a campaign mission.

### Commands (`package.json`)

| Command | Action |
| --- | --- |
| `bun run check` | Run unified `vp check` (format, Oxlint, and type-aware TypeScript checking) |
| `bun run typecheck` | Run `vp check --no-fmt --no-lint` across `src/`, `api/`, `tests/`, `middleware.ts`, and `vite.config.ts` |
| `bun run lint` | Lint with `vp lint` (Oxlint) |
| `bun run format` / `bun run format:check` | Format or verify formatting with `vp fmt` (Oxfmt) |
| `bun run verify:shaders` | Compile and validate all 32 GLSL ES 3.00 shaders offline with `@moreplease/glslang` |
| `bun run cpd` | Detect copy-paste duplication with `jscpd` (`ai` reporter, `.jscpd.json`) |
| `bun run test` | Run all TypeScript Vite+ test suites in `tests/` (`vp test --reporter=agent`) |
| `bun run build` / `bun run preview` | Build production web bundle into `dist/` (including `dist/_i18n/<locale>/`) and preview locally |
| `bun run balance` | Run offline headless AI mirror-match balance checks (`bun tools/mirror-balance.mjs`) |
| `bun run tauri:dev` / `bun run tauri:build` | Run or package the native Tauri v2 desktop app (`src-tauri/`) |
| `bun run tauri:build:locale <locale>` | Build a slim single-locale Tauri desktop bundle (`en`, `zh-CN`, `ru`, `de`, `es`, `ko`, `ja`) |

## Web deployment (Vercel)

Production builds deploy to Vercel (`vercel.json`) with `bun run build` outputting static assets + pre-rendered per-locale HTML/manifests (`dist/_i18n/<locale>/`) to `dist/`, routed by `middleware.ts` via `Accept-Language` and `?lang=` with `Vary: Accept-Language`.

Five serverless API routes power online features: `/api/signal`, `/api/matchmake`, `/api/replays`, `/api/replay-page` (rewritten from `/r/:id`), and `/api/replay-og`. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (and optionally `REPLAY_ADMIN_TOKEN`) to enable hosted signaling, public matchmaking, and `/r/:id` replay sharing; without Redis, client-side `.malfreplay` import/export, same-origin `BroadcastChannel`, and manual SDP token exchange continue working normally.

Production HTTP headers in `vercel.json` serve the Chrome Origin Trial tokens for `https://malfuture.com` (`WebMCP`, `WebRtcSctpSnap`, `HTMLInCanvas`, and `AIPromptAPIParams`) along with `Permissions-Policy: tools=(self)`.
