# AGENTS.md — MALFUTURE

- **Facade + submodule discipline**: Keep `src/game/simulation.ts`, `src/game/mapGen.ts`, `src/engine/renderer.ts`, and `styles/hud.css` as thin public facades; place new domain logic in `src/game/sim/`, `src/game/map/`, `src/engine/render/`, and `styles/hud/`.
- **Save & multiplayer parity**: Any new unit, building, player, or system state field must round-trip through `serializeState`/`restoreState` (`src/game/sim/serialization.ts`) and `packNetSnapshot`/`applyNetSnapshot` (`src/net/netSync.ts` + `src/game/sim/netSnapshotApply.ts`). New player commands must wire through `src/game/sim/netCommands.ts` and `src/net/netSync.ts` (including guest command allowlist/sanitization).
- **Observer, FoW & render purity**: Render passes (`src/engine/render/`), audio, inspectors (`src/game/entityStats.ts`), and observer views (`src/game/observerGate.ts`) must never mutate simulation state or leak unexplored Fog-of-War state.
- **HUD & copy judgment**: Keep direct-DOM HUD free of instructional copy; use `#06121a` text on cyan fills; structures build on placement (never a `READY` state); keep player-facing text free of build/transport jargon.
- **Verification**: Run `bun run verify:all` before finishing (automated lints in `vite.config.ts` and `tests/repoInvariants.test.ts` enforce all mechanical repo invariants).
