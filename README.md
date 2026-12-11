# MALFUTURE

MALFUTURE is a zero-runtime-dependency WebGL2 cyberpunk real-time strategy game written in strict TypeScript and playable directly in desktop browsers. Five asymmetric factions fight across destructible megacities and volatile Vitrix crystal fields in six game modes, supported by 2-6 player WebRTC multiplayer, deterministic replays, and an automated WebMCP agent interface.

[Play in browser at malfuture.com](https://malfuture.com) | [Download desktop app (macOS, Windows, Linux)](https://github.com/ccheney/malfuture/releases/latest)

![MALFUTURE cyberpunk night battle on Quadrant Megaplex](docs/gameplay.png)

## Desktop app downloads

MALFUTURE ships as an installable native desktop app built with Tauri v2 (`src-tauri/`). The desktop app launches directly in fullscreen RTS cursor mode, bundles the full offline soundtrack and art assets, proxies online matchmaking, signaling, and replay sharing to `malfuture.com`, and checks for signed updates automatically on launch and every 5 minutes while open outside matches.

Download the latest release from [GitHub Releases](https://github.com/ccheney/malfuture/releases/latest):

| Platform | Installer / package |
| --- | --- |
| macOS (Apple Silicon) | `MALFUTURE_*_aarch64.dmg` from [latest release](https://github.com/ccheney/malfuture/releases/latest) |
| macOS (Intel) | `MALFUTURE_*_x64.dmg` from [latest release](https://github.com/ccheney/malfuture/releases/latest) |
| Windows (x64) | `MALFUTURE_*_x64-setup.exe` or `MALFUTURE_*_x64_en-US.msi` from [latest release](https://github.com/ccheney/malfuture/releases/latest) |
| Linux (x64) | `MALFUTURE_*_amd64.AppImage`, `.deb`, or `.rpm` from [latest release](https://github.com/ccheney/malfuture/releases/latest) |

> **macOS note:** Builds are currently unsigned with Apple Developer ID. After dragging `MALFUTURE.app` to `/Applications`, if macOS says `"MALFUTURE" is damaged and can't be opened`, clear the browser quarantine attribute once:
> ```bash
> xattr -cr /Applications/MALFUTURE.app
> ```

## Game overview

Matches run on a deterministic 20 Hz simulation (`src/game/simulation.ts`) built around a dual economy of Vitrix crystals and Alloy. Viridian Vitrix spreads across moist terrain and corrodes unshielded infantry droids, while Voltaic Vitrix pays more per load and chain-detonates when struck by heavy fire. Rare Starfire pockets and pulsing Seep Mother Nodes replenish contested fields over the course of a match. Alloy comes from Alloy Salvage Relays, scrap fields, and battlefield wreckage rather than passive base extractors, so expansion and map control drive late-game tech.

Players build across three tech tiers spanning 27 structure types and 18 unit classes (`src/game/config.ts`, `src/game/wave2Factions.ts`). Upgrading the Construction Yard across four tiers raises the population cap from 32 to 56, 84, and 120. Base layout rewards adjacency bonuses, Grid Relay Pylons that extend build influence, concealed Sleeper Ambush Pods, hexagonal Aegis Shield Domes, and the three-stage Sovereignty Spire Wonder. Mid-match specialization adds 14 research upgrades, 10 faction-specific doctrines (two per faction), three global tactical directives, unit veterancy ranks, and three commander powers: Recon Sweep, EMP Shockwave, and Catalyst Strike.

## Factions

All five factions have distinct visual palettes, procedural 3D meshes, lore callsigns (`src/game/factionLore.ts`), and asymmetric mechanical bonuses (`src/game/config.ts`, `src/game/wave2Factions.ts`).

| Faction | Mechanical bonuses | Tactical focus |
| --- | --- | --- |
| Ironbloom Syndicate | +15% unit and building HP, +5% firepower | Armored frontline pushes, blast-plate defenses, Cybertruck scouts |
| Glassbone Collective | +15% unit speed, +20% harvest rate | Fast raiding columns, mobile economy, prism weapon grids |
| Chitin Covenant | Bio-synthetic Vitrix immunity and field regeneration | Rapid swarm pressure, rich crystal harvesting, bio-mechanical walkers |
| Aurelia Directorate | +10% unit speed, +15% building shields and power output | Hover-skimmer precision strikes, shielded outposts, orbital tech |
| Rustborn Nomads | -10% unit cost, +25% salvage and wreck recovery | Scrapyard convoys, Salvage Tow-Rigs, heavy diesel artillery |

## Game modes and maps

MALFUTURE ships six playable modes (`src/ui/lobbyModeBriefs.ts`, `src/game/expansionConfig.ts`) selectable in solo play or online lobbies.

| Mode | Format | Objective and rules |
| --- | --- | --- |
| Skirmish | 2P-6P FFA or teams | Standard RTS won by eliminating rivals, holding all Singularity Relics, holding all 3 Sacred Resonators, or completing a Stage 3 Wonder |
| Siege Protocol | Solo or co-op wave defense | Defend against escalating AI waves across Endless, 15-wave Holdout, or 20-wave Holdout variants |
| Monolith Siege | Asymmetric Citadel assault | Defenders hold a pre-built walled Citadel until the 15, 20, or 25 minute orbital relief clock expires; Attackers breach and destroy it first |
| Doomsday Protocol | 2P-6P arms race | Accelerated economy and tech pacing with configurable Catalyst Cannon limits and fast Wonder countdowns |
| Nomadic Protocol | 2P-6P mobile base survival | Finite depleting resources, Oasis Blooms, mobile MCV relocation, and optional Sudden Death MCV tracking |
| Tactical Gauntlet | Solo 1P or 2P co-op RTT | Zero-base commando operations with preset strike loadouts, patrol alarms, power links, skydrops, and medal scoring |

Thirty handcrafted maps span four biome archetypes (`megacity`, `wasteland`, `acid_marsh`, and `voltaic_caldera`): 21 Skirmish maps for 2-6 players, three Siege Protocol maps, two Monolith Siege maps, one Nomadic Protocol map, and three Tactical Gauntlet operations (`src/game/map/`). A seeded procedural map generator (`src/game/map/procedural.ts`) creates custom layouts with configurable player counts, biomes, and seeds.

Eight skirmish mutators alter match rules (`src/game/expansionConfig.ts`): Singularity Relics, Relic Ascendance Victory, Supply Caches (`Off`, `Standard`, `Crate Chaos`), Cataclysm Disasters (`Off`, `Rare`, `Standard`, `Chaos` featuring Orbital Derelict Crashes, Vitrix Ion Storms, and Acid Seep Surges), Destructible Bridges, Sacred Resonators Victory, Scene Rules and Anchors (Substations, Watch Posts, Fortified Ruins, Cryo Leaks, Tunnel Portals), and Diplomacy (war, truce, ally stances, and bounties in multi-human 3P+ matches).

## Multiplayer, AI, and replays

Online matches support 2-6 players over browser WebRTC (`RTCPeerConnection` and `RTCDataChannel`) in a host-star topology (`src/net/p2p.ts`, `src/net/netSync.ts`). Signaling works across three layers: a first-party locked-down `/api/signal` mailbox (`api/signal.ts`, backed by Upstash Redis with same-origin, fetch-metadata, custom-header, `MALF-XXXX` / `-MF0100-` format, timing-safe `hostSecret`, DataChannel-only SDP, and per-IP rate-limit checks) for internet and LAN rooms, same-origin `BroadcastChannel` for sub-15 ms multi-tab play, and copy-paste manual SDP offer/answer tokens for air-gapped connections. Room joins accept both `MALF-XXXX` codes and full invite URLs (`https://malfuture.com/?room=MALF-XXXX`). The transport supports DataChannel backpressure, in-match reconnection with seat reclaim, and optional WebRTC SCTP SNAP negotiation. Public room discovery and Quick Match run through `api/matchmake.ts` using native WebCrypto and `node:crypto` NIST post-quantum cryptography (`ML-KEM-768` / hybrid `X25519-ML-KEM-768` envelopes, `ML-DSA-65` signatures, and `AES-256-GCM`).

Offline opponents and co-op allies run on a five-layer Cognitive AI (`src/game/ai/`) combining scout-gated perception, influence maps, utility scoring, an economic solver, squad command, and cover-field staging. Four fair difficulties (`Easy`, `Normal`, `Hard`, `Brutal`) operate at 1.0x income and build rates with strict Fog of War; `Insane` (`unfair`) applies an opt-in 1.4x economic and build multiplier (`src/game/config.ts`).

Every match can record a deterministic gzipped `.malfreplay` v2 file (`src/game/replayManager.ts`) with 30-second whole-simulation keyframes, scrubbing, 0.5x-8x playback speeds, and observer Fog-of-War perspective switching (`src/game/observerGate.ts`). When Upstash Redis is configured on the deployment, players can publish replays to shareable `/r/:id` URLs with server-generated Open Graph preview cards (`api/replays.ts`, `api/replay-page.ts`, `api/replay-og.ts`).

## Engine, audio, and browser platform features

The renderer (`src/engine/renderer.ts`, `src/engine/render/`) is a custom WebGL2 forward multiple-render-target pipeline backed by 32 GLSL ES 3.00 shaders (`src/engine/shaders/`). Each frame renders 3-step cel shading, 2048 px PCF shadow maps, up to 24 dynamic point lights, Sobel ink outlines from a normal/depth/object-ID G-buffer, selective multi-pass bloom, screen-space ray-traced global illumination (`rtgi`), dynamic terrain craters, sweeping searchlights, day/night cycles, weather wetness, and ambient urban traffic. On capable displays, the renderer enables wide-gamut float16 HDR output (`src/engine/gl.ts`) and HTML-in-Canvas cyberpunk signage (`src/engine/htmlSignageAtlas.ts`). An adaptive performance governor (`src/engine/perfGovernor.ts`) scales GPU effects under load.

All 3D models are generated procedurally in code (`src/assets/`) with zero external model files: 225 faction-specific building and unit meshes (27 buildings and 18 units across all five factions), 182 city and biome prop meshes, and live-baked 3D HUD unit cards (`src/engine/render/iconBaker.ts`).

Audio runs on Web Audio and dual-deck HTML audio (`src/engine/music.ts`, `src/engine/audio.ts`, `src/engine/ambienceAudio.ts`). The soundtrack catalog contains 75 tracks across ambient, beatless, battle, and cataclysm moods that crossfade with combat heat, alongside 21 map intro stingers, 8 discovery stingers, 50 SFX entries, 32 robotic vocoder announcer cues with faction profiles, and fog-gated spatial ambience beds.

Three browser-native interfaces extend desktop play without third-party runtimes:

- WebMCP and Agent API (`src/net/webmcp.ts`, `src/net/webmcp/`): registers phase-aware `navigator.modelContext` tools (9 home tools, 10 lobby tools, 47 in-match tools split across 20 read-only and 27 action tools, 5 post-match tools, and 1 dev-only `audit_map` tool) enforced under strict Fog of War, mirrored on `window.__MALFUTURE__.agent` when `navigator.modelContext` is absent. Includes `get_decision_options` (`src/net/webmcp/decisionSurface.ts`) for a neutral `{ state, questions, actions }` decision surface covering unified Vitrix/Alloy spending, multi-front unit groups, global victory countdowns (`Wonder Ascendance`, `Singularity Core Ascendance`, `Sacred Resonators`, `Orbital Relief`), MCV expansion and multi-base anchors, Tier-2 calldowns, garrisons, commander powers, diplomacy, and session-local strategic plan memory (`set_strategic_plan`).
- On-device Chrome Built-in AI (`src/ai/localAi.ts`): uses Chrome's `LanguageModel`, `LanguageDetector`, and `Translator` APIs for faction banter, post-match Orbital Tactical Debriefs, and lobby chat translation, with deterministic offline fallbacks when unavailable.
- Local Voice Commander (`src/game/voiceCommander.ts`): wraps the Web Speech API with local processing and RTS command biasing so voice orders stay on device.

## Controls

MALFUTURE targets desktop viewports (`960 px` and wider) with mouse selection, confined pointer-lock edge scrolling, and full key remapping in Settings (`O`).

| Input | Action |
| --- | --- |
| Left-click / drag | Select unit, building, or marquee box (double-click selects visible type; `Shift` toggles) |
| Right-click | Smart order: move, attack, harvest, capture relay/landmark, or set rally point (`Shift` queues waypoints) |
| `W A S D` / Arrow keys / Middle-drag | Pan camera (`Wheel` zooms; `Q` / `E` rotates yaw; `R` resets yaw) |
| `1`-`9` (`Ctrl` / `Shift` / `Alt`) | Recall (double-tap centers), assign, add to, or steal control groups |
| `F1`-`F4` (`Ctrl+F1`-`F4`) | Jump to or save camera bookmarks (`F2` selects army) |
| `.` / `,` | Cycle idle workers / cycle idle combat units |
| `G` / `Z` / `U` | Attack-move / stop / pack or deploy MCV |
| `X` / `V` / `C` | EMP Shockwave / Recon Sweep / Catalyst Strike |
| `J` / `L` / `Y` / `K` | Spring Sleeper / Compound Lockdown / Advance Wonder / Sabotage Facility |
| `H` / `I` / `T` / `B` | Jump to HQ / select Harvester / toggle Tech Tree / jump to latest alert |
| `Space` / `P` / `O` / `Esc` | Pause (`Space` or `P`) / Settings / cancel current action |
| `` ` `` / `Enter` | Push-to-talk local Voice Commander (when enabled) / open chat |

## Repository layout

`package.json` contains `devDependencies` only (`@moreplease/glslang`, `@types/node`, `jscpd`, `typescript`, `vite` aliased to `@voidzero-dev/vite-plus-core`, and `vite-plus`); the shipped browser bundle has zero runtime libraries. Source code and tests under `src/`, `api/`, `tests/`, and `vite.config.ts` compile as strict TypeScript (`strict: true`, `isolatedModules: true`, `allowJs: false`). Large systems use stable facades (`simulation.ts`, `mapGen.ts`, `renderer.ts`, `styles/hud.css`) backed by focused submodules.

| Path | Contents |
| --- | --- |
| `src/main.ts` | Application boot, game loop, settings, autosave, and `window.__MALFUTURE__` bridge |
| `src/game/` | 20 Hz simulation facade, 18 `sim/` modules, map generator (`map/`), Cognitive AI (`ai/`), mode directors, input, replays, voice |
| `src/engine/` | WebGL2 MRT renderer facade, 21 `render/` pass modules, 32 GLSL ES 3.00 shaders (`shaders/`), camera, audio, music, perf governor |
| `src/assets/` | Procedural 3D building, unit, and city prop geometry plus faction palettes |
| `src/ui/` | Direct-DOM HUD, global victory countdown banners, lobby setup, map browser, tech tree, minimap, dialogs, and keybind store |
| `src/net/` | WebRTC P2P transport, SNAP/snapshot sync, matchmaking client, browser WebCrypto PQC, and WebMCP bridge (12 `webmcp/` submodules) |
| `src/ai/` | On-device Chrome Built-in AI manager and deterministic offline fallbacks |
| `styles/` | Hand-authored modular CSS (`hud.css` manifest importing `hud/*.css`) |
| `api/` | Five Vercel TypeScript serverless endpoints (`signal.ts`, `matchmake.ts`, `replays.ts`, `replay-page.ts`, `replay-og.ts`) and `_`-prefixed helpers |
| `assets/` | Static runtime audio (`music/`, `sfx/`), self-hosted fonts, posters, portraits, and share media copied to `dist/assets/` |
| `tests/` | 110 TypeScript Vite+ test suites covering simulation, maps, AI, shaders, UI, PQC, signaling, networking, replays, and WebMCP |
| `tools/` | Offline GLSL validator (`verify-shaders.mjs`), AI mirror-balance runner, intro frame profiler, and screenshot capture scripts |

## Local development and verification

Prerequisites: [asdf-vm](https://asdf-vm.com/) managing Bun (pinned in `.tool-versions`).

Install dev tooling and launch the Vite+ development server:

```bash
bun install
bun run dev
```

Run the full verification gate (`vp check` for formatting + Oxlint + `tsrs` strict TypeScript checking, offline `@moreplease/glslang` GLSL ES 3.00 validation, `jscpd` duplication check with AI reporting, all Vite+ test suites, and the Vite+ production build):

```bash
bun run verify:all
```

Individual commands from `package.json`:

| Command | Action |
| --- | --- |
| `bun run check` | Run unified `vp check` (format, Oxlint, and type-aware TypeScript checking) |
| `bun run typecheck` | Run `vp check --no-fmt --no-lint` across `src/`, `api/`, `tests/`, and `vite.config.ts` |
| `bun run lint` | Lint with `vp lint` (Oxlint) |
| `bun run format` / `bun run format:check` | Format or verify formatting with `vp fmt` (Oxfmt) |
| `bun run verify:shaders` | Compile and validate all 32 GLSL ES 3.00 shaders offline with `@moreplease/glslang` |
| `bun run cpd` | Detect copy-paste duplication with `jscpd` (`ai` reporter, `.jscpd.json`) |
| `bun run test` | Run all TypeScript Vite+ test suites in `tests/` (`vp test --reporter=agent`) |
| `bun run build` / `bun run preview` | Build production bundle into `dist/` (`vp build`) and preview locally (`vp preview`) |
| `bun run balance` | Run offline headless AI mirror-match balance checks (`bun tools/mirror-balance.mjs`) |
| `bun run tauri:dev` / `bun run tauri:build` | Run or package the native Tauri v2 desktop app (`src-tauri/`) |

## Deployment

Production builds deploy to Vercel (`vercel.json`) with `bun run build` outputting static assets to `dist/` and exposing five serverless API routes: `/api/signal`, `/api/matchmake`, `/api/replays`, `/api/replay-page` (rewritten from `/r/:id`), and `/api/replay-og`. First-party WebRTC signaling (`/api/signal`), matchmaking, and hosted replay publishing use Upstash Redis REST when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (with optional `REPLAY_ADMIN_TOKEN` for moderation); without Redis configured, replay upload and `/api/signal` return `503` while client-side `.malfreplay` export/import, same-origin `BroadcastChannel`, and manual SDP token signaling continue working normally.

Production HTTP headers in `vercel.json` serve the Chrome Origin Trial tokens for `https://malfuture.com` (`WebMCP`, `WebRtcSctpSnap`, `HTMLInCanvas`, and `AIPromptAPIParams`) along with `Permissions-Policy: tools=(self)`.

Desktop installers for macOS, Windows, and Linux are packaged with Tauri v2 (`src-tauri/`) and published via `.github/workflows/desktop-release.yml` with signed Ed25519 in-app updates. See [docs/desktop-release-runbook.md](docs/desktop-release-runbook.md) for the release and rollout procedure.

## License

MIT. See [LICENSE](LICENSE).
