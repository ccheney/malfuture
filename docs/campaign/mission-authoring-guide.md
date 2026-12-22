# Isolated Mission Authoring Guide

[The Last District](README.md) · [Field guide](operations/field-guide.md) · [Plans earned by chapter](progression.md)

Every campaign mission can be built, validated, and rehearsed in complete isolation—without finishing earlier missions, mutating player profiles, or editing engine code.

## Anatomy of an isolated mission package

An `IsolatedMissionAuthoringPackage` (`src/game/campaign/authoring/types.ts`) bundles everything needed to rehearse a standalone chapter:

- **Zero-history defaults**: `historyFlags: {}` and `priorMissions: []`.
- **Entry and exit handoffs** (`entryContract`, `exitContract`): explicit boundaries declaring where the detachment enters (`spawnCoord`), what prior state is required (empty for standalone authoring), which objectives complete the chapter (`victoryObjectiveIds`), and which flags export on victory (`exportedFlags`).
- **Swappable survey sheet** (`mapSpec`): a 25-cell (`A1..E5`) `CampaignMapSpec` materialized inside the 192×192 world (for example `TINY_AUTHORED_STREET_SPEC`, `40×35` tiles).
- **Local art overrides** (`localArtOverrides`): independent map theme, district skin IDs, per-cell landmark prop overrides, unit silhouette hooks, palette accent hex, commission refs, and audio cues.
- **Playable elements**: `detachment`, `courierCargo`, `discoveries` (witness-gated clues), `sideJob` (optional and reversible at any time), `encounters` (authored entrances, telegraphs, and cleared-entrance reversals), `objectives`, and `checkpoints`.

## Required handoff contracts

`validateIsolatedMissionPackage(pkg)` rejects any package missing `entryContract` or `exitContract` with `MISSING_HANDOFF_CONTRACT` before a rehearsal can run.

See `FAILING_MISSING_HANDOFF_EXAMPLE` in `src/game/campaign/authoring/missionTemplate.ts` for the canonical negative example (`exitContract: null`), and `TINY_ISOLATED_MISSION_PACKAGE` for the valid starter template.

## Swapping faction and chapter with fixtures

Use `swapAuthoringFixture(pkg, options)` (`src/game/campaign/authoring/harness.ts`) to rebind an authored mission to another command or chapter without modifying engine code:

```ts
import {
  TINY_ISOLATED_MISSION_PACKAGE,
  PASSING_ISOLATED_MISSION_TRACE,
  swapAuthoringFixture,
  runIsolatedMissionFieldRehearsal,
} from '../src/game/campaign/authoring/index.js';

const glassboneCh2 = swapAuthoringFixture(TINY_ISOLATED_MISSION_PACKAGE, {
  commandId: 'glassbone',
  chapterNumber: 2,
});

const chitinCh5 = swapAuthoringFixture(glassboneCh2, {
  commandId: 'chitin',
  chapterNumber: 5,
});

const report = runIsolatedMissionFieldRehearsal(chitinCh5, PASSING_ISOLATED_MISSION_TRACE);
```

Swapping faction and chapter automatically updates:

1. **Chapter roster policy** (`#333`): Yard tier cap, visible HUD tabs, active hotkeys, buildable structures, trainable units, research, doctrines, directives, and faction-only restrictions.
2. **Detachment units**: unit types, callsigns, movement classes, and `borrowed` flags drawn from `FACTION_AUTHORING_FIXTURES`.
3. **Local art defaults**: map theme, district skins, palette accent, and silhouette hooks aligned with `src/assets/campaign/inventory.ts`.

## Replacing the survey sheet or local art independently

Contributors can swap the street layout (`mapSpec`) and local art (`localArtOverrides`) independently:

- **Replace the survey sheet only**: pass `{ mapSpec: yourSheetSpec }` to `swapAuthoringFixture`. Keep all 25 named `A1..E5` cells, at least 2 droids abreast on public walkways (`minWalkwayWidthTiles: 2`), 4×4+ convoy turning aprons on vehicle lanes, and a continuous outer horizon. Encounter entrances, waypoints, and evidence points automatically re-anchor to the new sheet's `A1..E5` cell centers.
- **Supply custom local art only**: pass `{ localArtOverrides: { themeOverride, districtSkinIds, landmarkPropOverrides, unitSilhouetteHookIds, customCommissionRefs, paletteAccentHex, audioCueOverrides } }`. Overrides materialize onto a fresh map copy without mutating the base sheet or touching `src/game/campaign/` catalog files.

See `ALTERNATE_CANAL_SHEET_SPEC` (`45×35`) in `src/game/campaign/authoring/missionTemplate.ts` for a drop-in replacement sheet.

## Running a deterministic field rehearsal

`runIsolatedMissionFieldRehearsal(pkg, trace)` composes five deterministic layers at 20 Hz with zero profile or storage writes:

1. **Map layout & reachability** (`#330`): `loadCampaignMap` + `validateCampaignMapLayout`.
2. **Chapter roster enforcement** (`#333`): `resolveCampaignChapterRoster`, `buildChapterRosterHudView`, and `getCampaignNetCommandFailureReason` reject unearned future plans across both HUD hotkeys (`roster.hotkey_attempt`) and net commands (`roster.command_attempt`).
3. **Scenario engine & isolation** (`#329` / `#335`): `CampaignScenarioEngine` tracks witness discoveries, reversible side jobs, objectives, checkpoints, and victory.
4. **Courier drop, recovery & errands** (`#338`): `CampaignActorsController` enforces standable-tile cargo drops on carrier loss, escort recovery, delivery, and clean errand abandonment without reward.
5. **Conditional encounters** (`#340`): `CampaignPatrolDirector` enforces authored entrances, advance shutter/sign telegraphs, witnessed-evidence triggers, and cleared-entrance reversals (`surrender`, `reroute_alternate_road`, `quiet_stretch`).

`PASSING_ISOLATED_MISSION_TRACE` exercises all six core rehearsal beats (witnessed discovery, side-job abandonment, conditional encounter trigger and reversal, lost carrier drop and recovery, victory with `optionalRewardsClaimed: 0`, and future-plan hotkey/command rejections) and produces a reproducible `stateHash` and `reportHash`.

## Verification command

```bash
bunx vp test run tests/campaignMissionIsolation.test.ts
```
