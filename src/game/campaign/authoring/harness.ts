/**
 * Isolated mission validation, fixture swapping, and deterministic field rehearsal harness (#350).
 *
 * Composes:
 *  - #330 campaign map loader & layout validator (`loadCampaignMap`, `validateCampaignMapLayout`)
 *  - #333 chapter roster policy & HUD/net-command enforcement (`resolveCampaignChapterRoster`,
 *         `buildChapterRosterHudView`, `attachCampaignChapterRoster`, `getCampaignNetCommandFailureReason`)
 *  - #329 / #335 isolated deterministic scenario engine (`CampaignScenarioEngine`, zero profile/storage writes)
 *  - #338 courier, standable-drop, recovery & reversible errand controller (`CampaignActorsController`)
 *  - #340 conditional shutter/patrol encounter director (`CampaignPatrolDirector`, `validateEncounterScenario`)
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { MAP_SIZE, TILE_SIZE } from '../../../engine/math.js';
import { UNITS } from '../../config.js';
import { BIOME } from '../../map/constants.js';
import { blockingFootprintTiles, isWalkBlockingProp } from '../../map/propPlacement.js';
import {
  computeMovementClassReachability,
  loadCampaignMap,
  validateCampaignMapLayout,
  type CampaignCellSpec,
  type CampaignGameMap,
  type CampaignMapSpec,
} from '../../map/campaign/index.js';
import {
  SURVEY_GRID_COORDS,
  type CampaignCommandId,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../types.js';
import { detectDependencyCycles } from '../validate.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  getCampaignNetCommandFailureReason,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
  type CampaignHudRosterView,
  type CampaignProductionTabId,
  type CampaignRosterSimLike,
} from '../chapterRoster.js';
import {
  CAMPAIGN_SIM_DT,
  CampaignScenarioEngine,
  computeCanonicalHash,
  type CampaignCommand,
  type CampaignScenarioRuntimeDef,
} from '../runtime/index.js';
import { CampaignActorsController, isWorldPointStandable, type StandabilityGridAdapter } from '../actors/index.js';
import {
  CampaignPatrolDirector,
  validateEncounterScenario,
  type EncounterScenarioDef,
  type EncounterWaypoint,
} from '../encounters/index.js';
import { FACTION_AUTHORING_FIXTURES, buildDefaultLocalArtOverrides } from './missionTemplate.js';
import {
  MISSION_AUTHORING_SCHEMA_VERSION,
  type AuthoringDetachmentUnitSpec,
  type AuthoringFixtureSwapOptions,
  type AuthoringNetCommandName,
  type AuthoringValidationIssue,
  type AuthoringValidationResult,
  type FuturePlanAttemptAudit,
  type IsolatedMissionAuthoringPackage,
  type IsolatedMissionOrderedEvent,
  type IsolatedMissionRehearsalReport,
  type IsolatedMissionTrace,
  type IsolatedMissionTraceStep,
  type LocalArtOverrides,
} from './types.js';

const VALID_COORD_SET = new Set<string>(SURVEY_GRID_COORDS);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const NET_COMMAND_ALIAS_MAP: Readonly<Record<AuthoringNetCommandName, string>> = Object.freeze({
  place_building: 'placeBuilding',
  placeBuilding: 'placeBuilding',
  queue_building: 'queueBuilding',
  queueBuilding: 'queueBuilding',
  train_unit: 'trainUnit',
  trainUnit: 'trainUnit',
  research: 'research',
  use_power: 'usePower',
  usePower: 'usePower',
  choose_doctrine: 'chooseDoctrine',
  chooseDoctrine: 'chooseDoctrine',
  set_directive: 'setDirective',
  setDirective: 'setDirective',
  morph_unit: 'morphUnit',
  morphUnit: 'morphUnit',
  pack_yard: 'packYard',
  packYard: 'packYard',
  pack_facility: 'packFacility',
  packFacility: 'packFacility',
  upgrade_yard: 'upgradeYard',
  upgradeYard: 'upgradeYard',
});

function isValidCoord(coord: string | undefined | null): coord is SurveyGridCoord {
  return typeof coord === 'string' && VALID_COORD_SET.has(coord);
}

function mergeLocalArtOverrides(
  commandId: CampaignCommandId,
  base: LocalArtOverrides,
  patch: LocalArtOverrides | undefined,
  replaceFactionDefaults: boolean
): LocalArtOverrides {
  const factionDefaults = buildDefaultLocalArtOverrides(commandId);
  const seed = replaceFactionDefaults ? factionDefaults : base;
  return {
    themeOverride: patch?.themeOverride ?? seed.themeOverride,
    districtSkinIds: patch?.districtSkinIds ? [...patch.districtSkinIds] : [...(seed.districtSkinIds ?? [])],
    landmarkPropOverrides: patch?.landmarkPropOverrides ?? seed.landmarkPropOverrides,
    unitSilhouetteHookIds: {
      ...(seed.unitSilhouetteHookIds ?? {}),
      ...(patch?.unitSilhouetteHookIds ?? {}),
    },
    customCommissionRefs: patch?.customCommissionRefs
      ? [...patch.customCommissionRefs]
      : [...(seed.customCommissionRefs ?? [])],
    paletteAccentHex: patch?.paletteAccentHex ?? seed.paletteAccentHex,
    audioCueOverrides: {
      ...(seed.audioCueOverrides ?? {}),
      ...(patch?.audioCueOverrides ?? {}),
    },
  };
}

/**
 * Applies `localArtOverrides` and active `commandId` onto a fresh cloned `CampaignMapSpec`
 * without mutating the contributor's input sheet.
 */
export function materializeEffectiveMapSpec(pkg: IsolatedMissionAuthoringPackage): CampaignMapSpec {
  const propOverrides = pkg.localArtOverrides.landmarkPropOverrides;
  let cells = pkg.mapSpec.cells;
  if (propOverrides && Object.keys(propOverrides).length > 0) {
    const nextCells: Record<string, CampaignCellSpec> = {};
    for (const coord of SURVEY_GRID_COORDS) {
      const existing = pkg.mapSpec.cells[coord];
      const overrideProps = propOverrides[coord];
      nextCells[coord] = overrideProps ? { ...existing, props: [...overrideProps] } : existing;
    }
    cells = nextCells as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
  }

  return {
    ...pkg.mapSpec,
    theme: pkg.localArtOverrides.themeOverride ?? pkg.mapSpec.theme,
    cells,
    factionSpawns: pkg.mapSpec.factionSpawns.map((sp) =>
      sp.role === 'player' ? { ...sp, faction: pkg.commandId } : sp
    ),
  };
}

/**
 * Pure immutable fixture swapper: lets contributors swap faction, chapter number, survey sheet,
 * or local art overrides independently without touching engine code or mutating the base package.
 */
export function swapAuthoringFixture(
  pkg: IsolatedMissionAuthoringPackage,
  swap: AuthoringFixtureSwapOptions
): IsolatedMissionAuthoringPackage {
  const commandId: CampaignCommandId = swap.commandId ?? pkg.commandId;
  const chapterNumber: CampaignMissionIndex = swap.chapterNumber ?? pkg.chapterNumber;
  const factionChanged = commandId !== pkg.commandId;
  const detachmentOnly =
    swap.detachmentOnly ??
    (swap.chapterNumber !== undefined ? chapterNumber === 1 : (pkg.detachmentOnly ?? chapterNumber === 1));
  const rosterPolicy = resolveCampaignChapterRoster(commandId, chapterNumber, { team: 0, detachmentOnly });
  const fx = FACTION_AUTHORING_FIXTURES[commandId];

  const detachment: AuthoringDetachmentUnitSpec[] = pkg.detachment.map((unit) => {
    const archetype = unit.role === 'courier' ? fx.courierUnit : unit.role === 'escort' ? fx.escortUnit : fx.scoutUnit;
    const nextType = factionChanged ? archetype.unitType : unit.unitType;
    const nextCallsign = factionChanged ? archetype.callsign : unit.callsign;
    const nextClass = factionChanged ? archetype.movementClass : unit.movementClass;
    const nextHp = factionChanged ? archetype.hp : unit.hp;
    const nextSpeed = factionChanged ? archetype.speed : unit.speed;
    return {
      ...unit,
      unitType: nextType,
      callsign: nextCallsign,
      movementClass: nextClass,
      hp: nextHp,
      speed: nextSpeed,
      borrowed: !rosterPolicy.allowedTrainableUnits.has(nextType),
    };
  });

  const missionId = `${commandId}-0${chapterNumber}` as CampaignMissionId;
  const encounters: EncounterScenarioDef = {
    ...pkg.encounters,
    id: `enc:${pkg.id}:${commandId}:ch${chapterNumber}`,
    commandId,
    missionId,
  };

  const localArtOverrides = mergeLocalArtOverrides(
    commandId,
    pkg.localArtOverrides,
    swap.localArtOverrides,
    factionChanged
  );

  return {
    ...pkg,
    commandId,
    chapterNumber,
    difficulty: swap.difficulty ?? pkg.difficulty,
    detachmentOnly,
    historyFlags: swap.historyFlags ?? pkg.historyFlags,
    priorMissions: swap.priorMissions ?? pkg.priorMissions,
    mapSpec: swap.mapSpec ?? pkg.mapSpec,
    localArtOverrides,
    detachment,
    encounters,
  };
}

/**
 * Validates an `IsolatedMissionAuthoringPackage` before rehearsal:
 *  - Rejects missing entry or exit handoff contracts with `MISSING_HANDOFF_CONTRACT`
 *  - Validates map layout via #330 `loadCampaignMap` + `validateCampaignMapLayout`
 *  - Validates encounters via #340 `validateEncounterScenario`
 *  - Validates detachment, courier cargo, side job, objectives, checkpoints, and local art overrides
 */
export function validateIsolatedMissionPackage(pkg: IsolatedMissionAuthoringPackage): AuthoringValidationResult {
  const issues: AuthoringValidationIssue[] = [];

  if (!pkg.entryContract) {
    issues.push({
      code: 'MISSING_HANDOFF_CONTRACT',
      path: 'entryContract',
      message: `Mission package "${pkg.id}" is missing its required MissionEntryContract handoff record.`,
      suggestion:
        'Provide an entryContract with id, label, spawnCoord (A1..E5), requiredPriorMissions, and requiredHistoryFlags.',
    });
  } else {
    if (
      !pkg.entryContract.id.trim() ||
      !pkg.entryContract.label.trim() ||
      !isValidCoord(pkg.entryContract.spawnCoord)
    ) {
      issues.push({
        code: 'INVALID_HANDOFF_CONTRACT',
        path: 'entryContract',
        message: `Entry handoff contract on "${pkg.id}" must specify a non-empty id, label, and valid A1..E5 spawnCoord.`,
      });
    }
  }

  const objectiveIds = new Set(pkg.objectives.map((o) => o.id));
  if (!pkg.exitContract) {
    issues.push({
      code: 'MISSING_HANDOFF_CONTRACT',
      path: 'exitContract',
      message: `Mission package "${pkg.id}" is missing its required MissionExitContract handoff record.`,
      suggestion: 'Provide an exitContract with id, label, exitCoord (A1..E5), victoryObjectiveIds, and exportedFlags.',
    });
  } else {
    if (!pkg.exitContract.id.trim() || !pkg.exitContract.label.trim() || !isValidCoord(pkg.exitContract.exitCoord)) {
      issues.push({
        code: 'INVALID_HANDOFF_CONTRACT',
        path: 'exitContract',
        message: `Exit handoff contract on "${pkg.id}" must specify a non-empty id, label, and valid A1..E5 exitCoord.`,
      });
    }
    if (pkg.exitContract.victoryObjectiveIds.length === 0) {
      issues.push({
        code: 'INVALID_HANDOFF_CONTRACT',
        path: 'exitContract.victoryObjectiveIds',
        message: `Exit handoff "${pkg.exitContract.id}" must bind at least one primary victory objective.`,
      });
    } else {
      for (const objId of pkg.exitContract.victoryObjectiveIds) {
        if (!objectiveIds.has(objId)) {
          issues.push({
            code: 'INVALID_HANDOFF_CONTRACT',
            path: 'exitContract.victoryObjectiveIds',
            message: `Exit handoff "${pkg.exitContract.id}" references unknown objective "${objId}".`,
          });
        }
      }
    }
  }

  // Validate objectives & cycle-freedom
  if (pkg.objectives.length === 0) {
    issues.push({
      code: 'INVALID_OBJECTIVES',
      path: 'objectives',
      message: `Mission package "${pkg.id}" must declare at least one objective.`,
    });
  } else {
    const adjacency = new Map<string, readonly string[]>();
    for (const obj of pkg.objectives) {
      adjacency.set(obj.id, obj.prerequisites ?? []);
      for (const pre of obj.prerequisites ?? []) {
        if (!objectiveIds.has(pre)) {
          issues.push({
            code: 'INVALID_OBJECTIVES',
            path: `objectives.${obj.id}.prerequisites`,
            message: `Objective "${obj.id}" references missing prerequisite "${pre}".`,
          });
        }
      }
    }
    for (const cycle of detectDependencyCycles(adjacency)) {
      issues.push({
        code: 'INVALID_OBJECTIVES',
        path: 'objectives',
        message: `Objective prerequisite cycle detected: ${cycle.join(' -> ')}.`,
      });
    }
  }

  if (pkg.checkpoints.length === 0) {
    issues.push({
      code: 'INVALID_CHECKPOINTS',
      path: 'checkpoints',
      message: `Mission package "${pkg.id}" must define at least one retry checkpoint before its irreversible beat.`,
    });
  }

  // Validate detachment & cargo & side job
  if (pkg.detachment.length === 0) {
    issues.push({
      code: 'INVALID_DETACHMENT',
      path: 'detachment',
      message: `Mission package "${pkg.id}" must supply at least one detachment unit.`,
    });
  }
  const seenUnitIds = new Set<number>();
  for (const unit of pkg.detachment) {
    if (seenUnitIds.has(unit.id)) {
      issues.push({
        code: 'INVALID_DETACHMENT',
        path: `detachment[${unit.id}]`,
        message: `Duplicate detachment unit ID ${unit.id}.`,
      });
    }
    seenUnitIds.add(unit.id);
    if (!UNITS[unit.unitType]) {
      issues.push({
        code: 'INVALID_DETACHMENT',
        path: `detachment[${unit.id}].unitType`,
        message: `Unknown unitType "${unit.unitType}" on unit #${unit.id}.`,
      });
    }
    if (!isValidCoord(unit.startCoord)) {
      issues.push({
        code: 'INVALID_DETACHMENT',
        path: `detachment[${unit.id}].startCoord`,
        message: `Invalid startCoord "${String(unit.startCoord)}" on unit #${unit.id}.`,
      });
    }
  }

  if (!isValidCoord(pkg.courierCargo.pickupCoord) || !isValidCoord(pkg.courierCargo.deliveryCoord)) {
    issues.push({
      code: 'INVALID_COURIER_CARGO',
      path: 'courierCargo',
      message: `Courier cargo "${pkg.courierCargo.id}" must declare valid A1..E5 pickupCoord and deliveryCoord.`,
    });
  }

  if (
    !pkg.sideJob.spec.optional ||
    !isValidCoord(pkg.sideJob.spec.acceptCoord) ||
    !isValidCoord(pkg.sideJob.departureBayCoord) ||
    !isValidCoord(pkg.sideJob.deliveryCoord)
  ) {
    issues.push({
      code: 'INVALID_SIDE_JOB',
      path: 'sideJob',
      message: `Side job "${pkg.sideJob.spec.id}" must be optional and declare valid A1..E5 coordinates.`,
    });
  }

  // Validate local art overrides
  if (pkg.localArtOverrides.paletteAccentHex && !HEX_COLOR_RE.test(pkg.localArtOverrides.paletteAccentHex)) {
    issues.push({
      code: 'INVALID_LOCAL_ART_OVERRIDE',
      path: 'localArtOverrides.paletteAccentHex',
      message: `Invalid hex color "${pkg.localArtOverrides.paletteAccentHex}" (expected #rrggbb).`,
    });
  }
  if (pkg.localArtOverrides.landmarkPropOverrides) {
    for (const [coord, list] of Object.entries(pkg.localArtOverrides.landmarkPropOverrides)) {
      if (!isValidCoord(coord)) {
        issues.push({
          code: 'INVALID_LOCAL_ART_OVERRIDE',
          path: `localArtOverrides.landmarkPropOverrides.${coord}`,
          message: `Invalid survey cell "${coord}" in landmarkPropOverrides.`,
        });
        continue;
      }
      for (const prop of list ?? []) {
        if (!prop.type.trim() || prop.u < 0 || prop.u > 1 || prop.v < 0 || prop.v > 1) {
          issues.push({
            code: 'INVALID_LOCAL_ART_OVERRIDE',
            path: `localArtOverrides.landmarkPropOverrides.${coord}`,
            message: `Landmark prop override "${prop.type}" at ${coord} must keep u/v within [0, 1].`,
          });
        }
      }
    }
  }

  // #330 map validation
  let mapValidation: AuthoringValidationResult['mapValidation'] = null;
  try {
    const effectiveSpec = materializeEffectiveMapSpec(pkg);
    const loadedMap = loadCampaignMap(effectiveSpec, { seed: effectiveSpec.seed, strict: false });
    mapValidation = validateCampaignMapLayout(loadedMap);
    for (const mapIssue of mapValidation.issues) {
      issues.push({
        code: 'INVALID_MAP_LAYOUT',
        path: 'mapSpec',
        message: `[${mapIssue.code}] ${mapIssue.message}`,
      });
    }
  } catch (err) {
    issues.push({
      code: 'INVALID_MAP_LAYOUT',
      path: 'mapSpec',
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // #340 encounter validation
  const encounterValidation = validateEncounterScenario(pkg.encounters);
  for (const encIssue of encounterValidation.issues) {
    issues.push({
      code: 'INVALID_ENCOUNTER_SCENARIO',
      path: encIssue.groupId ? `encounters.groups.${encIssue.groupId}` : 'encounters',
      message: `[${encIssue.code}] ${encIssue.message}`,
    });
  }

  return {
    valid: issues.length === 0,
    packageId: pkg.id,
    issues,
    mapValidation,
    encounterValidation,
  };
}

export function assertValidIsolatedMissionPackage(pkg: IsolatedMissionAuthoringPackage): AuthoringValidationResult {
  const result = validateIsolatedMissionPackage(pkg);
  if (!result.valid) {
    const summary = result.issues.map((i) => `${i.code} (${i.path}): ${i.message}`).join('; ');
    throw new Error(`Invalid isolated mission package "${pkg.id}": ${summary}`);
  }
  return result;
}

function buildMapStandabilityAdapter(map: CampaignGameMap): {
  readonly adapter: StandabilityGridAdapter;
  readonly propBlocked: Uint8Array;
} {
  const propBlocked = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (const prop of map.props ?? []) {
    if (!prop || !isWalkBlockingProp(prop.type)) continue;
    const tx = prop.tx ?? Math.floor(prop.x / TILE_SIZE);
    const tz = prop.tz ?? Math.floor(prop.z / TILE_SIZE);
    for (const idx of blockingFootprintTiles(prop.type, tx, tz, MAP_SIZE)) {
      propBlocked[idx] = 1;
    }
  }

  const isTileStandable = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) return false;
    const idx = tz * MAP_SIZE + tx;
    if (map.campaign.playableMask[idx] !== 1 || map.walkGrid[idx] !== 1 || propBlocked[idx] !== 0) return false;
    const b = map.biomes[idx];
    return b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP;
  };

  return {
    propBlocked,
    adapter: {
      tileSize: TILE_SIZE,
      isTileStandable,
      isWorldStandable: (x: number, z: number) => isTileStandable(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)),
      worldToTile: (x: number, z: number) => ({ tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) }),
      tileToWorld: (tx: number, tz: number) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
    },
  };
}

function reanchorWaypoints(
  map: CampaignGameMap,
  waypoints: readonly EncounterWaypoint[]
): readonly EncounterWaypoint[] {
  return waypoints.map((wp) => {
    const pt = map.campaign.cells[wp.coord].worldCenter;
    return { ...wp, x: pt.x, z: pt.z };
  });
}

function reanchorEncounterScenarioToMap(map: CampaignGameMap, scenario: EncounterScenarioDef): EncounterScenarioDef {
  return {
    ...scenario,
    entrances: scenario.entrances.map((ent) => {
      const pt = map.campaign.cells[ent.coord].worldCenter;
      return { ...ent, x: pt.x, z: pt.z };
    }),
    streets: scenario.streets.map((st) => ({
      ...st,
      waypoints: reanchorWaypoints(map, st.waypoints),
    })),
    groups: scenario.groups.map((grp) => ({
      ...grp,
      routeWaypoints: reanchorWaypoints(map, grp.routeWaypoints),
      ...(grp.surpriseTrigger?.kind === 'witnessed_evidence'
        ? {
            surpriseTrigger: {
              ...grp.surpriseTrigger,
              x: map.campaign.cells[grp.surpriseTrigger.coord].worldCenter.x,
              z: map.campaign.cells[grp.surpriseTrigger.coord].worldCenter.z,
            },
          }
        : {}),
      ...(grp.clearedEntranceBranch?.alternateWaypoints
        ? {
            clearedEntranceBranch: {
              ...grp.clearedEntranceBranch,
              alternateWaypoints: reanchorWaypoints(map, grp.clearedEntranceBranch.alternateWaypoints),
            },
          }
        : {}),
      ...(grp.retreatPlan
        ? {
            retreatPlan: {
              ...grp.retreatPlan,
              rallyWaypoints: reanchorWaypoints(map, grp.retreatPlan.rallyWaypoints),
            },
          }
        : {}),
    })),
  };
}

function buildScenarioRuntimeDef(pkg: IsolatedMissionAuthoringPackage): CampaignScenarioRuntimeDef {
  const discoveryIds = pkg.discoveries.map((d) => d.id);
  const objectives = pkg.objectives.map((obj) => {
    if (obj.kind === 'deliver') {
      return {
        ...obj,
        completeWhen: {
          kind: 'all' as const,
          conditions: [
            ...(obj.prerequisites ?? []).map((pid) => ({
              kind: 'objective_status' as const,
              objectiveId: pid,
              status: 'completed' as const,
            })),
            { kind: 'flag_equals' as const, flag: 'cargo_delivered', value: true },
          ],
        },
      };
    }
    if (discoveryIds.length > 0 && obj.kind === 'reach') {
      return {
        ...obj,
        completeWhen: { kind: 'discoveries_all' as const, discoveryIds },
      };
    }
    return { ...obj };
  });

  return {
    id: pkg.id,
    title: pkg.title,
    commandId: pkg.commandId,
    difficulty: pkg.difficulty ?? 'standard',
    objectives,
    discoveries: pkg.discoveries.map((d) => ({
      id: d.id,
      coord: d.coord,
      title: d.title,
      summary: d.summary,
      requiresFriendlyWitness: d.requiresFriendlyWitness,
      ...(d.dialogueKey ? { dialogueKey: d.dialogueKey } : {}),
      ...(d.defaultLineVersion ? { defaultLineVersion: d.defaultLineVersion } : {}),
    })),
    sideJobs: [
      {
        spec: pkg.sideJob.spec,
        targetProgress: 1,
        ...(pkg.sideJob.parcelId ? { parcelId: pkg.sideJob.parcelId } : {}),
        reward: {
          id: pkg.sideJob.spec.rewardId,
          summary: pkg.sideJob.spec.rewardSummary,
          credits: pkg.sideJob.rewardCredits,
          alloy: pkg.sideJob.rewardAlloy,
          sideJobId: pkg.sideJob.spec.id,
        },
        allowReacceptAfterAbandon: true,
      },
    ],
    checkpoints: pkg.checkpoints,
    triggers: [
      {
        id: 'trigger:cargo-delivered',
        actions: [
          { kind: 'commit_irreversible', eventId: pkg.checkpoints[0]?.beforeIrreversibleEventId ?? 'evt:mission-exit' },
          { kind: 'set_flag', flag: 'cargo_delivered', value: true },
        ],
      },
    ],
    initialState: {
      flags: { ...pkg.historyFlags },
    },
  };
}

function createRosterAuditSim(policy: CampaignChapterRosterPolicy): CampaignRosterSimLike {
  const buildings = policy.hasAnyProduction
    ? [...policy.allowedBuildings].map((type, idx) => ({
        id: idx + 1,
        type,
        team: 0,
        hp: 500,
        buildProgress: 1,
        yardTier: type === 'yard' ? Math.max(1, policy.maxYardTier) : 1,
      }))
    : [];
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  const sim: CampaignRosterSimLike = {
    localTeam: 0,
    playerTeam: 0,
    teams: [{ faction: policy.commandId, isHuman: true, research: new Set<string>(policy.allowedResearch) }],
    buildings,
    buildingById,
    units: [],
    unitById: new Map(),
  };
  attachCampaignChapterRoster(sim, policy);
  return sim;
}

function evaluateHotkeyAttempt(
  simTick: number,
  policy: CampaignChapterRosterPolicy,
  hudView: CampaignHudRosterView,
  hotkey: string,
  targetPlanId?: string
): FuturePlanAttemptAudit {
  const resolvedTarget = targetPlanId ?? hotkey;
  if (hotkey.startsWith('build:')) {
    const bId = hotkey.slice('build:'.length);
    const allowed = policy.allowedBuildableBuildings.has(bId);
    return {
      simTick,
      channel: 'hotkey',
      input: hotkey,
      targetPlanId: bId,
      allowed,
      failureCode: allowed ? null : policy.hasAnyProduction ? 'FUTURE_PLAN_HOTKEY_HIDDEN' : 'ZERO_BASE_MODE',
      reason: allowed
        ? `Build hotkey "${hotkey}" is unlocked in Chapter ${policy.missionIndex}.`
        : `Build hotkey "${hotkey}" is hidden and rejected by Chapter ${policy.missionIndex} roster (${policy.commandId}).`,
    };
  }
  if (hotkey.startsWith('train:')) {
    const uId = hotkey.slice('train:'.length);
    const allowed = policy.allowedTrainableUnits.has(uId);
    return {
      simTick,
      channel: 'hotkey',
      input: hotkey,
      targetPlanId: uId,
      allowed,
      failureCode: allowed ? null : policy.hasAnyProduction ? 'FUTURE_PLAN_HOTKEY_HIDDEN' : 'ZERO_BASE_MODE',
      reason: allowed
        ? `Train hotkey "${hotkey}" is unlocked in Chapter ${policy.missionIndex}.`
        : `Train hotkey "${hotkey}" is hidden and rejected by Chapter ${policy.missionIndex} roster (${policy.commandId}).`,
    };
  }
  if (hotkey.startsWith('research:')) {
    const rId = hotkey.slice('research:'.length);
    const allowed = policy.allowedResearch.has(rId);
    return {
      simTick,
      channel: 'hotkey',
      input: hotkey,
      targetPlanId: rId,
      allowed,
      failureCode: allowed ? null : policy.hasAnyProduction ? 'FUTURE_PLAN_HOTKEY_HIDDEN' : 'ZERO_BASE_MODE',
      reason: allowed
        ? `Research hotkey "${hotkey}" is unlocked in Chapter ${policy.missionIndex}.`
        : `Research hotkey "${hotkey}" is hidden and rejected by Chapter ${policy.missionIndex} roster (${policy.commandId}).`,
    };
  }
  if (hotkey.startsWith('tab:')) {
    const tab = hotkey.slice('tab:'.length) as CampaignProductionTabId;
    const allowed = hudView.visibleTabs.includes(tab);
    return {
      simTick,
      channel: 'hotkey',
      input: hotkey,
      targetPlanId: tab,
      allowed,
      failureCode: allowed ? null : 'FUTURE_PLAN_HOTKEY_HIDDEN',
      reason: allowed
        ? `Production tab hotkey "${hotkey}" is visible in Chapter ${policy.missionIndex}.`
        : `Production tab hotkey "${hotkey}" is omitted in Chapter ${policy.missionIndex} (${policy.commandId}).`,
    };
  }

  const allowed = hudView.activeHotkeys.has(hotkey);
  return {
    simTick,
    channel: 'hotkey',
    input: hotkey,
    targetPlanId: resolvedTarget,
    allowed,
    failureCode: allowed ? null : policy.hasAnyProduction ? 'FUTURE_PLAN_HOTKEY_HIDDEN' : 'ZERO_BASE_MODE',
    reason: allowed
      ? `HUD hotkey "${hotkey}" is active in Chapter ${policy.missionIndex}.`
      : `HUD hotkey "${hotkey}" is inactive and rejected in Chapter ${policy.missionIndex} (${policy.commandId}).`,
  };
}

function evaluateNetCommandAttempt(
  simTick: number,
  rosterSim: CampaignRosterSimLike,
  policy: CampaignChapterRosterPolicy,
  command: AuthoringNetCommandName,
  targetPlanId: string,
  extraPayload?: Readonly<Record<string, unknown>>
): FuturePlanAttemptAudit {
  const normalized = NET_COMMAND_ALIAS_MAP[command];
  const payload: Record<string, unknown> = {
    type: targetPlanId,
    researchId: targetPlanId,
    powerId: targetPlanId,
    doctrineId: targetPlanId,
    edictId: targetPlanId,
    morphType: targetPlanId,
    ...(extraPayload ?? {}),
  };
  const failure = getCampaignNetCommandFailureReason(rosterSim, 0, normalized, payload);
  const allowed = failure === null;
  return {
    simTick,
    channel: 'net_command',
    input: `${command}(${targetPlanId})`,
    targetPlanId,
    allowed,
    failureCode: failure ? failure.code : null,
    reason: allowed
      ? `Net command "${command}" for "${targetPlanId}" authorized in Chapter ${policy.missionIndex}.`
      : `Net command "${command}" for "${targetPlanId}" rejected (${failure.code}) by Chapter ${policy.missionIndex} roster (${policy.commandId}).`,
  };
}

/**
 * Runs a complete isolated deterministic field rehearsal composing #330, #333, #335/#329, #338, and #340.
 * Never reads or writes player profiles or persistent storage.
 */
export function runIsolatedMissionFieldRehearsal(
  pkg: IsolatedMissionAuthoringPackage,
  trace: IsolatedMissionTrace
): IsolatedMissionRehearsalReport {
  const validation = assertValidIsolatedMissionPackage(pkg);
  const entryContract = pkg.entryContract!;
  const exitContract = pkg.exitContract!;
  const difficulty = trace.difficulty ?? pkg.difficulty ?? 'standard';
  const seed = Math.trunc(trace.seed) >>> 0 || 1;

  // 1. Materialize & validate map (#330)
  const effectiveMapSpec = materializeEffectiveMapSpec(pkg);
  const map = loadCampaignMap(effectiveMapSpec, { seed, strict: false });
  const mapValidation = validateCampaignMapLayout(map);
  const { adapter: standabilityGrid, propBlocked } = buildMapStandabilityAdapter(map);

  // 2. Resolve & bind chapter roster policy (#333)
  const detachmentOnly = pkg.detachmentOnly ?? pkg.chapterNumber === 1;
  const rosterPolicy = resolveCampaignChapterRoster(pkg.commandId, pkg.chapterNumber, {
    team: 0,
    detachmentOnly,
  });
  const hudView = buildChapterRosterHudView(rosterPolicy, { factionId: pkg.commandId });
  const rosterSim = createRosterAuditSim(rosterPolicy);

  // 3. Create isolated scenario engine (#329 / #335)
  const runtimeDef = buildScenarioRuntimeDef(pkg);
  const engine = new CampaignScenarioEngine(runtimeDef, {
    seed,
    difficulty,
    playerTeam: 0,
  });

  // 4. Create courier/recovery/errand controller (#338)
  const pickupCenter = map.campaign.cells[pkg.courierCargo.pickupCoord].worldCenter;
  const deliveryCenter = map.campaign.cells[pkg.courierCargo.deliveryCoord].worldCenter;
  const returnCoord = pkg.courierCargo.returnRouteCoord ?? entryContract.spawnCoord;
  const returnCenter = map.campaign.cells[returnCoord].worldCenter;
  const sjAcceptCenter = map.campaign.cells[pkg.sideJob.spec.acceptCoord].worldCenter;
  const sjBayCenter = map.campaign.cells[pkg.sideJob.departureBayCoord].worldCenter;
  const sjDeliverCenter = map.campaign.cells[pkg.sideJob.deliveryCoord].worldCenter;

  const actors = new CampaignActorsController(
    {
      scenarioId: pkg.id,
      commandId: pkg.commandId,
      playerTeam: 0,
      tileSize: TILE_SIZE,
      units: pkg.detachment.map((u) => {
        const pt = map.campaign.cells[u.startCoord].worldCenter;
        return {
          id: u.id,
          callsign: u.callsign,
          type: u.unitType,
          team: 0,
          x: pt.x,
          z: pt.z,
          hp: u.hp,
          maxHp: u.hp,
          speed: u.speed,
          sightTiles: u.visionRadiusTiles ?? 8,
        };
      }),
      objects: [
        {
          id: pkg.courierCargo.id,
          label: pkg.courierCargo.label,
          objectClass: 'ordinary_cargo',
          cargoKind: pkg.courierCargo.cargoKind,
          initialCoord: pkg.courierCargo.pickupCoord,
          initialX: pickupCenter.x,
          initialZ: pickupCenter.z,
          compulsoryDropCoord: pkg.courierCargo.deliveryCoord,
          compulsoryDropX: deliveryCenter.x,
          compulsoryDropZ: deliveryCenter.z,
          requiresFullRoad: pkg.courierCargo.requiresFullRoad ?? true,
          returnRoute: {
            routeId: `return:${pkg.courierCargo.id}`,
            label: `Return route to ${returnCoord}`,
            returnCoord,
            returnX: returnCenter.x,
            returnZ: returnCenter.z,
            waypoints: [returnCoord],
          },
        },
        ...(pkg.sideJob.parcelId
          ? [
              {
                id: pkg.sideJob.parcelId,
                label: pkg.sideJob.parcelLabel ?? pkg.sideJob.spec.title,
                objectClass: 'ordinary_cargo' as const,
                cargoKind: 'parcel' as const,
                initialCoord: pkg.sideJob.spec.acceptCoord,
                initialX: sjAcceptCenter.x,
                initialZ: sjAcceptCenter.z,
                departureBayCoord: pkg.sideJob.departureBayCoord,
                departureBayX: sjBayCenter.x,
                departureBayZ: sjBayCenter.z,
                compulsoryDropCoord: pkg.sideJob.deliveryCoord,
                compulsoryDropX: sjDeliverCenter.x,
                compulsoryDropZ: sjDeliverCenter.z,
              },
            ]
          : []),
      ],
      errands: [
        {
          id: pkg.sideJob.spec.id,
          title: pkg.sideJob.spec.title,
          callerName: pkg.sideJob.callerName,
          acceptCoord: pkg.sideJob.spec.acceptCoord,
          acceptX: sjAcceptCenter.x,
          acceptZ: sjAcceptCenter.z,
          departureBayCoord: pkg.sideJob.departureBayCoord,
          departureBayX: sjBayCenter.x,
          departureBayZ: sjBayCenter.z,
          deliveryCoord: pkg.sideJob.deliveryCoord,
          deliveryX: sjDeliverCenter.x,
          deliveryZ: sjDeliverCenter.z,
          ...(pkg.sideJob.parcelId ? { parcelId: pkg.sideJob.parcelId } : {}),
          rewardId: pkg.sideJob.spec.rewardId,
          rewardSummary: pkg.sideJob.spec.rewardSummary,
          waitsForDeliberateAction: true,
          physicalRule: pkg.sideJob.spec.physicalRule,
        },
      ],
    },
    { standabilityGrid }
  );

  // 5. Create conditional patrol & shutter encounter director (#340)
  const anchoredEncounters = reanchorEncounterScenarioToMap(map, pkg.encounters);
  const director = new CampaignPatrolDirector(anchoredEncounters, {
    seed,
    difficulty,
    bus: engine.bus,
  });

  // Track detachment movement classes & rehearsal audit logs
  const unitSpecById = new Map(pkg.detachment.map((u) => [u.id, u]));
  const discoveryById = new Map(pkg.discoveries.map((d) => [d.id, d]));
  const rosterAttempts: FuturePlanAttemptAudit[] = [];
  const customOrderedEvents: Array<Omit<IsolatedMissionOrderedEvent, 'seq'>> = [
    {
      simTick: 0,
      source: 'handoff',
      kind: 'handoff.entry_validated',
      summary: `Entered "${pkg.title}" via ${entryContract.id} at ${entryContract.spawnCoord} (zero prior history=${String(pkg.priorMissions.length === 0 && Object.keys(pkg.historyFlags).length === 0)}).`,
      details: {
        entryContractId: entryContract.id,
        spawnCoord: entryContract.spawnCoord,
        commandId: pkg.commandId,
        chapterNumber: pkg.chapterNumber,
      },
    },
  ];

  let lostCarrierUnitId: number | null = null;
  let recoveredByUnitId: number | null = null;
  let deliveredAtCoord: SurveyGridCoord | null = null;

  // Group trace steps by tick deterministically
  const stepsByTick = new Map<number, IsolatedMissionTraceStep[]>();
  for (const step of trace.steps) {
    const t = Math.max(0, Math.trunc(step.simTick));
    const list = stepsByTick.get(t);
    if (list) list.push(step);
    else stepsByTick.set(t, [step]);
  }

  let nextCmdSeq = 1;
  const maxStepTick = trace.steps.reduce((acc, s) => Math.max(acc, Math.trunc(s.simTick)), 0);
  const totalTicks = Math.max(trace.totalTicks, maxStepTick + 2);

  for (let tick = 1; tick <= totalTicks; tick++) {
    const tickSteps = stepsByTick.get(tick) ?? [];
    const engineCommands: CampaignCommand[] = [];

    for (const step of tickSteps) {
      switch (step.kind) {
        case 'unit.move': {
          const u = actors.getUnit(step.payload.unitId);
          const uSpec = unitSpecById.get(step.payload.unitId);
          if (!u || u.hp <= 0 || !uSpec) break;
          const fromTx = Math.floor(u.x / TILE_SIZE);
          const fromTz = Math.floor(u.z / TILE_SIZE);
          const targetCell = map.campaign.cells[step.payload.coord];
          const reach = computeMovementClassReachability(map, fromTx, fromTz, uSpec.movementClass, propBlocked);
          if (reach[targetCell.center.tz * MAP_SIZE + targetCell.center.tx] !== 1) break;
          actors.moveUnit(u.id, targetCell.worldCenter.x, targetCell.worldCenter.z, step.payload.coord);
          if (step.payload.witnessDiscoveryId) {
            const disc = discoveryById.get(step.payload.witnessDiscoveryId);
            if (disc) {
              engineCommands.push({
                seq: nextCmdSeq++,
                simTick: tick,
                kind: 'discovery.witness',
                payload: {
                  discoveryId: disc.id,
                  witnessUnitId: u.id,
                  witnessLabel: u.callsign,
                },
              });
              if (disc.evidenceId) {
                director.recordWitnessedEvidence(disc.evidenceId, disc.coord, u.id);
              }
            }
          }
          break;
        }
        case 'cargo.pickup': {
          const prev = actors.getCarriedObject(step.payload.objectId);
          const wasDropped = prev?.state === 'dropped';
          const res = actors.pickUpObject(step.payload.objectId, step.payload.unitId, 10);
          if (res.ok && wasDropped && step.payload.objectId === pkg.courierCargo.id) {
            recoveredByUnitId = step.payload.unitId;
          }
          break;
        }
        case 'cargo.deliver': {
          const res = actors.deliverObject(step.payload.objectId, step.payload.unitId, { maxRange: 10 });
          if (res.delivered && step.payload.objectId === pkg.courierCargo.id) {
            deliveredAtCoord = pkg.courierCargo.deliveryCoord;
            engineCommands.push({
              seq: nextCmdSeq++,
              simTick: tick,
              kind: 'trigger.fire',
              payload: { triggerId: 'trigger:cargo-delivered' },
            });
          }
          break;
        }
        case 'unit.destroy': {
          const victim = actors.getUnit(step.payload.unitId);
          if (!victim || victim.hp <= 0) break;
          if (step.payload.hazardCoord) {
            const hazardPt = map.campaign.cells[step.payload.hazardCoord].worldCenter;
            actors.moveUnit(victim.id, hazardPt.x, hazardPt.z, step.payload.hazardCoord);
          }
          const dropped = actors.destroyUnit(victim.id, step.payload.reason ?? 'destroyed');
          if (dropped.droppedObjectIds.includes(pkg.courierCargo.id)) {
            lostCarrierUnitId = victim.id;
          }
          break;
        }
        case 'side_job.accept': {
          const accepted = actors.acceptErrand(step.payload.sideJobId, step.payload.unitId);
          if (accepted.accepted) {
            engineCommands.push({
              seq: nextCmdSeq++,
              simTick: tick,
              kind: 'side_job.accept',
              payload: { sideJobId: step.payload.sideJobId, unitId: step.payload.unitId },
            });
          }
          break;
        }
        case 'side_job.abandon': {
          if (step.payload.reason === 'returned_to_bay' && step.payload.unitId !== undefined) {
            const ret = actors.returnErrandToDepartureBay(step.payload.sideJobId, step.payload.unitId, 10);
            if (!ret.returned) actors.abandonErrand(step.payload.sideJobId, 'returned_to_bay');
          } else {
            actors.abandonErrand(step.payload.sideJobId, step.payload.reason);
          }
          engineCommands.push({
            seq: nextCmdSeq++,
            simTick: tick,
            kind: 'side_job.abandon',
            payload: {
              sideJobId: step.payload.sideJobId,
              reason: step.payload.reason === 'urgent_redirect' ? 'move_order' : step.payload.reason,
            },
          });
          break;
        }
        case 'side_job.complete': {
          const done = actors.completeErrand(step.payload.sideJobId, step.payload.unitId);
          if (done.completed) {
            engineCommands.push({
              seq: nextCmdSeq++,
              simTick: tick,
              kind: 'side_job.progress',
              payload: {
                sideJobId: step.payload.sideJobId,
                stepId: 'completed',
                summary: 'Optional side job delivered.',
              },
            });
          }
          break;
        }
        case 'encounter.clear_entrance': {
          director.clearEntrance(step.payload.entranceId, step.payload.unitId);
          break;
        }
        case 'encounter.witness_evidence': {
          director.recordWitnessedEvidence(step.payload.evidenceId, step.payload.coord, step.payload.unitId);
          break;
        }
        case 'encounter.public_event': {
          director.emitPublicEvent(step.payload.publicEventId, step.payload.headline, step.payload.soundDescription);
          break;
        }
        case 'roster.hotkey_attempt': {
          const audit = evaluateHotkeyAttempt(
            tick,
            rosterPolicy,
            hudView,
            step.payload.hotkey,
            step.payload.targetPlanId
          );
          rosterAttempts.push(audit);
          customOrderedEvents.push({
            simTick: tick,
            source: 'roster',
            kind: audit.allowed ? 'roster.hotkey_allowed' : 'roster.hotkey_rejected',
            summary: audit.reason,
            details: { hotkey: audit.input, targetPlanId: audit.targetPlanId, failureCode: audit.failureCode },
          });
          break;
        }
        case 'roster.command_attempt': {
          const audit = evaluateNetCommandAttempt(
            tick,
            rosterSim,
            rosterPolicy,
            step.payload.command,
            step.payload.targetPlanId,
            step.payload.commandPayload
          );
          rosterAttempts.push(audit);
          customOrderedEvents.push({
            simTick: tick,
            source: 'roster',
            kind: audit.allowed ? 'roster.command_allowed' : 'roster.command_rejected',
            summary: audit.reason,
            details: {
              command: step.payload.command,
              targetPlanId: audit.targetPlanId,
              failureCode: audit.failureCode,
            },
          });
          break;
        }
        case 'checkpoint.save': {
          actors.saveCheckpoint(step.payload.checkpointId);
          engineCommands.push({
            seq: nextCmdSeq++,
            simTick: tick,
            kind: 'checkpoint.request',
            payload: { checkpointId: step.payload.checkpointId },
          });
          break;
        }
        case 'briefing.pause': {
          engineCommands.push({
            seq: nextCmdSeq++,
            simTick: tick,
            kind: 'briefing.pause',
            payload: { paused: step.payload.paused, ...(step.payload.reason ? { reason: step.payload.reason } : {}) },
          });
          break;
        }
      }
    }

    // Step all three deterministic runtime controllers together at 20 Hz
    actors.step(50);
    director.step(CAMPAIGN_SIM_DT, {
      playerUnits: actors.getUnits().map((u) => ({
        id: u.id,
        type: u.type,
        team: u.team,
        x: u.x,
        z: u.z,
        hp: u.hp,
        sightRange: (u.sightTiles ?? 8) * TILE_SIZE,
      })),
    });
    engine.step(CAMPAIGN_SIM_DT, engineCommands);
  }

  const finalEngineState = engine.serializeState();
  const exitTriggered = finalEngineState.outcome === 'victory';
  if (exitTriggered) {
    customOrderedEvents.push({
      simTick: finalEngineState.simTick,
      source: 'handoff',
      kind: 'handoff.exit_completed',
      summary: `Completed exit handoff "${exitContract.id}" at ${exitContract.exitCoord}.`,
      details: {
        exitContractId: exitContract.id,
        exitCoord: exitContract.exitCoord,
        exportedFlags: exitContract.exportedFlags,
      },
    });
  }

  // Merge all ordered event streams deterministically by (simTick, sourceOrder, subIndex)
  const sourceRank: Readonly<Record<IsolatedMissionOrderedEvent['source'], number>> = {
    handoff: 0,
    roster: 1,
    actor: 2,
    encounter: 3,
    scenario: 4,
  };
  const mergedRaw: Array<Omit<IsolatedMissionOrderedEvent, 'seq'> & { readonly subSeq: number }> = [];
  customOrderedEvents.forEach((ev, idx) => mergedRaw.push({ ...ev, subSeq: idx }));
  actors.getEvents().forEach((ev) => {
    mergedRaw.push({
      simTick: ev.simTick,
      source: 'actor',
      kind: ev.kind,
      summary: ev.summary,
      details: ev.details,
      subSeq: ev.seq,
    });
  });
  director.getEvents().forEach((ev) => {
    mergedRaw.push({
      simTick: ev.simTick,
      source: 'encounter',
      kind: ev.kind,
      summary: `Encounter event ${ev.kind}`,
      details: ev.payload as unknown as Readonly<Record<string, unknown>>,
      subSeq: ev.seq,
    });
  });
  engine.bus.getHistory().forEach((ev) => {
    mergedRaw.push({
      simTick: ev.simTick,
      source: 'scenario',
      kind: ev.kind,
      summary: `Scenario event ${ev.kind}`,
      details: ev.payload as unknown as Readonly<Record<string, unknown>>,
      subSeq: ev.seq,
    });
  });
  mergedRaw.sort((a, b) => a.simTick - b.simTick || sourceRank[a.source] - sourceRank[b.source] || a.subSeq - b.subSeq);
  const orderedEvents: IsolatedMissionOrderedEvent[] = mergedRaw.map((ev, idx) => ({
    seq: idx + 1,
    simTick: ev.simTick,
    source: ev.source,
    kind: ev.kind,
    summary: ev.summary,
    details: ev.details,
  }));

  // Summarize courier drop/recovery, side job, encounters, roster enforcement, and art profile
  const cargoRecord = actors.getCarriedObject(pkg.courierCargo.id);
  const droppedTile = cargoRecord?.lastSafeDrop
    ? {
        tx: cargoRecord.lastSafeDrop.tx,
        tz: cargoRecord.lastSafeDrop.tz,
        ...(cargoRecord.lastSafeDrop.coord ? { coord: cargoRecord.lastSafeDrop.coord } : {}),
      }
    : null;
  const dropTileStandable = cargoRecord?.lastSafeDrop
    ? isWorldPointStandable(cargoRecord.lastSafeDrop.x, cargoRecord.lastSafeDrop.z, standabilityGrid, TILE_SIZE)
    : false;

  const errandRecord = actors.getErrand(pkg.sideJob.spec.id);
  const paidRewardIds = [...new Set([...finalEngineState.paidRewardIds, ...actors.getPaidRewardIds()])].sort();
  const optionalRewardsClaimed = paidRewardIds.includes(pkg.sideJob.spec.rewardId) ? 1 : 0;

  const encEvents = director.getEvents();
  const telegraphedGroupIds = [
    ...new Set(encEvents.filter((e) => e.kind === 'encounter.telegraph_shown').map((e) => e.payload.groupId)),
  ].sort();
  const emergedGroupIds = [
    ...new Set(encEvents.filter((e) => e.kind === 'encounter.emerged').map((e) => e.payload.groupId)),
  ].sort();
  const reversedGroupIds = [
    ...new Set(encEvents.filter((e) => e.kind === 'encounter.reversed').map((e) => e.payload.groupId)),
  ].sort();
  const triggeredGroupIds = [...new Set([...telegraphedGroupIds, ...emergedGroupIds, ...reversedGroupIds])].sort();
  const clearedEntranceIds = [
    ...new Set(encEvents.filter((e) => e.kind === 'entrance.cleared').map((e) => e.payload.entranceId)),
  ].sort();

  const rejectedHotkeyAttempts = rosterAttempts.filter((a) => a.channel === 'hotkey' && !a.allowed).length;
  const rejectedCommandAttempts = rosterAttempts.filter((a) => a.channel === 'net_command' && !a.allowed).length;
  const actorInvariants = actors.auditInvariants(undefined, rosterPolicy);
  const fx = FACTION_AUTHORING_FIXTURES[pkg.commandId];

  const stateHash = computeCanonicalHash({
    engineState: finalEngineState,
    actorState: actors.serializeState(),
    encounterState: director.getStateSnapshot(),
    rosterAttempts,
    handoffExitTriggered: exitTriggered,
  });

  const reportBase = {
    schemaVersion: MISSION_AUTHORING_SCHEMA_VERSION,
    packageId: pkg.id,
    traceId: trace.id,
    seed,
    commandId: pkg.commandId,
    chapterNumber: pkg.chapterNumber,
    mapId: map.id,
    footprint: { widthTiles: map.campaign.playBounds.widthTiles, heightTiles: map.campaign.playBounds.heightTiles },
    historyIsolation: {
      zeroPriorHistory: pkg.priorMissions.length === 0 && Object.keys(pkg.historyFlags).length === 0,
      historyFlags: { ...pkg.historyFlags },
      priorMissions: [...pkg.priorMissions],
      persistentWrites: 0 as const,
      storageTouched: false as const,
    },
    handoff: {
      entryContractId: entryContract.id,
      exitContractId: exitContract.id,
      exportedFlags: exitTriggered ? { ...exitContract.exportedFlags } : {},
      exitTriggered,
    },
    validation,
    mapValidation,
    outcome: finalEngineState.outcome,
    outcomeReason: finalEngineState.outcomeReason,
    finalTick: finalEngineState.simTick,
    elapsedBattleTimeMs: finalEngineState.sceneMs,
    discoveriesWitnessed: [...finalEngineState.discoveryOrder],
    sideJob: {
      id: pkg.sideJob.spec.id,
      status: errandRecord?.status ?? 'available',
      acceptCount: errandRecord?.acceptCount ?? 0,
      abandonCount: errandRecord?.abandonCount ?? 0,
      lastAbandonReason: errandRecord?.lastAbandonReason ?? null,
      rewardClaimed: Boolean(errandRecord?.rewardPaid),
    },
    optionalRewardsClaimed,
    paidRewardIds,
    courierRecovery: {
      objectId: pkg.courierCargo.id,
      finalState: cargoRecord?.state ?? 'staged',
      carrierLost: lostCarrierUnitId !== null,
      lostCarrierUnitId,
      droppedAtTile: droppedTile,
      dropTileStandable,
      recoveredByUnitId,
      recoveryCount: cargoRecord?.recoveryCount ?? 0,
      delivered: cargoRecord?.state === 'delivered',
      deliveredAtCoord,
    },
    encounters: {
      triggeredGroupIds,
      telegraphedGroupIds,
      emergedGroupIds,
      reversedGroupIds,
      clearedEntranceIds,
      eventKinds: encEvents.map((e) => e.kind),
      events: encEvents,
    },
    rosterEnforcement: {
      policyKey: rosterPolicy.key,
      commandId: pkg.commandId,
      chapterNumber: pkg.chapterNumber,
      maxYardTier: rosterPolicy.maxYardTier,
      hasAnyProduction: rosterPolicy.hasAnyProduction,
      visibleTabs: [...hudView.visibleTabs],
      activeHotkeys: [...hudView.activeHotkeys].sort(),
      allowedBuildings: [...rosterPolicy.allowedBuildableBuildings].sort(),
      allowedUnits: [...rosterPolicy.allowedTrainableUnits].sort(),
      allowedResearch: [...rosterPolicy.allowedResearch].sort(),
      attempts: rosterAttempts,
      rejectedHotkeyAttempts,
      rejectedCommandAttempts,
      allFutureAttemptsRejected: rosterAttempts.length > 0 && rosterAttempts.every((a) => !a.allowed),
    },
    artProfile: {
      commandId: pkg.commandId,
      mapTheme: effectiveMapSpec.theme,
      districtSkinIds: [...(pkg.localArtOverrides.districtSkinIds ?? fx.defaultDistrictSkinIds)],
      unitSilhouetteHooks: { ...fx.unitSilhouetteHookIds, ...(pkg.localArtOverrides.unitSilhouetteHookIds ?? {}) },
      landmarkOverrideCoords: Object.keys(
        pkg.localArtOverrides.landmarkPropOverrides ?? {}
      ).sort() as SurveyGridCoord[],
      customCommissionRefs: [...(pkg.localArtOverrides.customCommissionRefs ?? [])],
      paletteAccentHex: pkg.localArtOverrides.paletteAccentHex ?? fx.paletteAccentHex,
      audioCueOverrides: { ...(pkg.localArtOverrides.audioCueOverrides ?? {}) },
    },
    orderedEvents,
    actorInvariants,
    stateHash,
  };

  return {
    ...reportBase,
    reportHash: computeCanonicalHash(reportBase),
  };
}

/** Concise plain-text field rehearsal report for mission contributors and CI logs. */
export function formatIsolatedMissionReport(report: IsolatedMissionRehearsalReport): string {
  return [
    `Isolated Mission Rehearsal: ${report.packageId} (${report.traceId})`,
    `Faction: ${report.commandId} · Chapter ${report.chapterNumber} · Map: ${report.mapId} (${report.footprint.widthTiles}x${report.footprint.heightTiles})`,
    `Outcome: ${report.outcome.toUpperCase()} · ZeroHistory: ${String(report.historyIsolation.zeroPriorHistory)} · OptionalRewards: ${report.optionalRewardsClaimed}`,
    `Discoveries: [${report.discoveriesWitnessed.join(', ')}] · SideJob: ${report.sideJob.status} (accept=${report.sideJob.acceptCount}, abandon=${report.sideJob.abandonCount})`,
    `Courier: ${report.courierRecovery.finalState} (lost=${String(report.courierRecovery.carrierLost)}, standableDrop=${String(report.courierRecovery.dropTileStandable)}, recoveries=${report.courierRecovery.recoveryCount})`,
    `Encounters: emerged=[${report.encounters.emergedGroupIds.join(', ')}], reversed=[${report.encounters.reversedGroupIds.join(', ')}]`,
    `Roster Rejections: hotkeys=${report.rosterEnforcement.rejectedHotkeyAttempts}, commands=${report.rosterEnforcement.rejectedCommandAttempts}`,
    `Hashes: state=${report.stateHash} report=${report.reportHash}`,
  ].join('\n');
}
