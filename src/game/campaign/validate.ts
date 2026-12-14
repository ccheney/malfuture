/**
 * Strict, deterministic validator for MALFUTURE campaign catalogs and scenarios.
 * Rejects missing references, duplicate IDs, orphan prerequisites, cross-command dependencies,
 * cycles (with exact cycle paths), invalid grids/footprints, disallowed faction roster items,
 * and unresolved source sheets (via an optional caller-supplied resolver callback).
 */

import {
  CAMPAIGN_BROADCAST_ORDER,
  CAMPAIGN_CATALOG_SCHEMA_VERSION,
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  CAMPAIGN_WORLD_TILE_SIZE,
  SURVEY_GRID_COORDS,
  formatMissionNumber,
  makeMissionId,
  type CampaignCatalog,
  type CampaignCommandDef,
  type CampaignCommandId,
  type CampaignMapBoundary,
  type CampaignMissionDef,
  type CampaignMissionIndex,
  type CampaignObjectiveSpec,
  type CampaignRetryContract,
  type CampaignScenarioContract,
  type CampaignSideJobSpec,
  type SurveyGridCoord,
} from './types.js';

export type CampaignValidationCode =
  | 'INVALID_SCHEMA_VERSION'
  | 'INVALID_COMMAND_COUNT'
  | 'INVALID_COMMAND_SET'
  | 'INVALID_MISSION_COUNT'
  | 'INVALID_MISSION_ORDER'
  | 'INVALID_HOME_VISIT_COUNT'
  | 'INVALID_HOME_VISIT_UNLOCK'
  | 'INVALID_ENDING'
  | 'INVALID_BROADCAST'
  | 'DUPLICATE_ID'
  | 'MISSING_REFERENCE'
  | 'ORPHAN_PREREQUISITE'
  | 'CROSS_COMMAND_PREREQUISITE'
  | 'PREREQUISITE_CYCLE'
  | 'INVALID_MAP_BOUNDARY'
  | 'INVALID_ECONOMY'
  | 'INVALID_ROSTER_RESTRICTION'
  | 'INVALID_CROSS_LINK'
  | 'MISSING_SOURCE_SHEET';

export interface CampaignValidationIssue {
  readonly code: CampaignValidationCode;
  readonly path: string;
  readonly offendingIds: readonly string[];
  readonly cyclePath?: readonly string[];
  readonly message: string;
}

export interface CampaignValidationOptions {
  readonly resolveSheet?: (sheetPath: string) => boolean;
}

export interface CampaignValidationResult {
  readonly valid: boolean;
  readonly issues: readonly CampaignValidationIssue[];
}

const VALID_GRID_COORD_SET = new Set<string>(SURVEY_GRID_COORDS);
const REQUIRED_ROOT_SHEETS = [
  'docs/campaign/progression.md',
  'docs/campaign/interludes.md',
  'docs/campaign/fracture.md',
  'docs/campaign/operations/last-lift.md',
] as const;

const RELAY_COMMAND_ORDER: readonly (CampaignCommandId | 'joint')[] = [
  'glassbone',
  'chitin',
  'rustborn',
  'aurelia',
  'ironbloom',
  'joint',
];

function pushIssue(
  issues: CampaignValidationIssue[],
  code: CampaignValidationCode,
  path: string,
  offendingIds: readonly string[],
  message: string,
  cyclePath?: readonly string[]
): void {
  issues.push({
    code,
    path,
    offendingIds,
    ...(cyclePath ? { cyclePath } : {}),
    message,
  });
}

function registerUniqueId(
  seen: Map<string, string>,
  id: string,
  path: string,
  label: string,
  issues: CampaignValidationIssue[]
): boolean {
  const prev = seen.get(id);
  if (prev) {
    pushIssue(
      issues,
      'DUPLICATE_ID',
      path,
      [id],
      `Duplicate ${label} ID "${id}" at ${path} (already defined at ${prev}).`
    );
    return false;
  }
  seen.set(id, path);
  return true;
}

export function detectDependencyCycles(
  adjacency: ReadonlyMap<string, readonly string[]>
): readonly (readonly string[])[] {
  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const stack: string[] = [];
  const stackIndex = new Map<string, number>();
  const cycles: string[][] = [];
  const seenKeys = new Set<string>();

  function dfs(node: string): void {
    state.set(node, 1);
    stackIndex.set(node, stack.length);
    stack.push(node);

    const neighbors = adjacency.get(node) ?? [];
    for (const next of neighbors) {
      if (!adjacency.has(next)) continue;
      const nextState = state.get(next) ?? 0;
      if (nextState === 0) {
        dfs(next);
      } else if (nextState === 1) {
        const startIdx = stackIndex.get(next);
        if (startIdx !== undefined) {
          const cycle = [...stack.slice(startIdx), next];
          const canonical = cycle.slice(0, -1).toSorted().join('|') + ':' + cycle.length;
          if (!seenKeys.has(canonical)) {
            seenKeys.add(canonical);
            cycles.push(cycle);
          }
        }
      }
    }

    stack.pop();
    stackIndex.delete(node);
    state.set(node, 2);
  }

  for (const node of adjacency.keys()) {
    if ((state.get(node) ?? 0) === 0) dfs(node);
  }
  return cycles;
}

function validateFootprint(
  widthTiles: number,
  heightTiles: number,
  path: string,
  entityId: string,
  issues: CampaignValidationIssue[]
): void {
  const validW = Number.isInteger(widthTiles) && widthTiles >= 1 && widthTiles <= CAMPAIGN_WORLD_TILE_SIZE;
  const validH = Number.isInteger(heightTiles) && heightTiles >= 1 && heightTiles <= CAMPAIGN_WORLD_TILE_SIZE;
  if (!validW || !validH) {
    pushIssue(
      issues,
      'INVALID_MAP_BOUNDARY',
      `${path}.footprint`,
      [entityId],
      `Footprint for "${entityId}" must be integer tiles within 1..${CAMPAIGN_WORLD_TILE_SIZE} (got ${widthTiles}x${heightTiles}).`
    );
  }
}

function validateCoord(
  coord: SurveyGridCoord | string,
  path: string,
  ownerId: string,
  issues: CampaignValidationIssue[]
): void {
  if (!VALID_GRID_COORD_SET.has(coord)) {
    pushIssue(
      issues,
      'MISSING_REFERENCE',
      path,
      [ownerId, coord],
      `Invalid survey grid coordinate "${coord}" on "${ownerId}" at ${path} (expected A1..E5).`
    );
  }
}

function validateMapBoundary(
  map: CampaignMapBoundary,
  path: string,
  entityId: string,
  issues: CampaignValidationIssue[]
): void {
  validateFootprint(map.footprint.widthTiles, map.footprint.heightTiles, path, entityId, issues);
  if (map.allowGeneratedSkirmishOverlay !== false) {
    pushIssue(
      issues,
      'INVALID_MAP_BOUNDARY',
      `${path}.allowGeneratedSkirmishOverlay`,
      [entityId],
      `Map boundary "${entityId}" must forbid generated skirmish overlays (allowGeneratedSkirmishOverlay: false).`
    );
  }
  if (map.minWalkwayWidthUnits < 2) {
    pushIssue(
      issues,
      'INVALID_MAP_BOUNDARY',
      `${path}.minWalkwayWidthUnits`,
      [entityId],
      `Map boundary "${entityId}" must keep at least 2 droids abreast on public walkways.`
    );
  }
  const grid = map.grid as Record<string, string>;
  const missingCoords = SURVEY_GRID_COORDS.filter((coord) => !grid[coord] || grid[coord].trim().length === 0);
  if (missingCoords.length > 0) {
    pushIssue(
      issues,
      'INVALID_MAP_BOUNDARY',
      `${path}.grid`,
      [entityId, ...missingCoords],
      `Map "${entityId}" survey grid is missing labels for coordinates: ${missingCoords.join(', ')}.`
    );
  }
  const extraCoords = Object.keys(grid).filter((coord) => !VALID_GRID_COORD_SET.has(coord));
  if (extraCoords.length > 0) {
    pushIssue(
      issues,
      'INVALID_MAP_BOUNDARY',
      `${path}.grid`,
      [entityId, ...extraCoords],
      `Map "${entityId}" survey grid has invalid coordinates outside A1..E5: ${extraCoords.join(', ')}.`
    );
  }
}

function validateScenarioInternals(params: {
  readonly scenarioId: string;
  readonly path: string;
  readonly objectives: readonly CampaignObjectiveSpec[];
  readonly sideJobs: readonly CampaignSideJobSpec[];
  readonly retry: CampaignRetryContract;
  readonly issues: CampaignValidationIssue[];
}): void {
  const { scenarioId, path, objectives, sideJobs, retry, issues } = params;
  const objectiveIds = new Map<string, string>();
  const adjacency = new Map<string, readonly string[]>();

  if (objectives.length === 0) {
    pushIssue(
      issues,
      'MISSING_REFERENCE',
      `${path}.objectives`,
      [scenarioId],
      `Scenario "${scenarioId}" must declare at least one objective.`
    );
  }

  for (let i = 0; i < objectives.length; i++) {
    const obj = objectives[i];
    const objPath = `${path}.objectives[${i}]`;
    registerUniqueId(objectiveIds, obj.id, objPath, 'objective', issues);
    adjacency.set(obj.id, obj.prerequisites ?? []);
    for (const coord of obj.targetCoords ?? []) {
      validateCoord(coord, `${objPath}.targetCoords`, obj.id, issues);
    }
  }

  for (let i = 0; i < objectives.length; i++) {
    const obj = objectives[i];
    const objPath = `${path}.objectives[${i}]`;
    for (const prereqId of obj.prerequisites ?? []) {
      if (!objectiveIds.has(prereqId)) {
        pushIssue(
          issues,
          'ORPHAN_PREREQUISITE',
          `${objPath}.prerequisites`,
          [obj.id, prereqId],
          `Orphan prerequisite on objective "${obj.id}": prerequisite "${prereqId}" does not exist in scenario "${scenarioId}".`
        );
      }
    }
  }

  for (const cycle of detectDependencyCycles(adjacency)) {
    pushIssue(
      issues,
      'PREREQUISITE_CYCLE',
      `${path}.objectives`,
      cycle,
      `Cycle detected in objective prerequisites for "${scenarioId}": ${cycle.join(' -> ')}.`,
      cycle
    );
  }

  const sideJobIds = new Map<string, string>();
  const rewardIds = new Map<string, string>();
  for (let i = 0; i < sideJobs.length; i++) {
    const sj = sideJobs[i];
    const sjPath = `${path}.sideJobs[${i}]`;
    registerUniqueId(sideJobIds, sj.id, sjPath, 'side job', issues);
    registerUniqueId(rewardIds, sj.rewardId, `${sjPath}.rewardId`, 'side job reward', issues);
    validateCoord(sj.acceptCoord, `${sjPath}.acceptCoord`, sj.id, issues);
    if (sj.returnCoord) validateCoord(sj.returnCoord, `${sjPath}.returnCoord`, sj.id, issues);
  }

  const checkpointIds = new Map<string, string>();
  if (retry.checkpoints.length === 0) {
    pushIssue(
      issues,
      'MISSING_REFERENCE',
      `${path}.retry.checkpoints`,
      [scenarioId],
      `Scenario "${scenarioId}" must define at least one checkpoint before an irreversible event.`
    );
  }
  for (let i = 0; i < retry.checkpoints.length; i++) {
    const cp = retry.checkpoints[i];
    const cpPath = `${path}.retry.checkpoints[${i}]`;
    registerUniqueId(checkpointIds, cp.id, cpPath, 'checkpoint', issues);
    if (cp.triggerObjectiveId && !objectiveIds.has(cp.triggerObjectiveId)) {
      pushIssue(
        issues,
        'MISSING_REFERENCE',
        `${cpPath}.triggerObjectiveId`,
        [cp.id, cp.triggerObjectiveId],
        `Checkpoint "${cp.id}" references missing objective "${cp.triggerObjectiveId}" in scenario "${scenarioId}".`
      );
    }
  }
}

function validateSheetPath(
  sheetPath: string,
  ownerId: string,
  path: string,
  resolveSheet: ((p: string) => boolean) | undefined,
  issues: CampaignValidationIssue[]
): void {
  if (!sheetPath || sheetPath.trim().length === 0) {
    pushIssue(
      issues,
      'MISSING_SOURCE_SHEET',
      path,
      [ownerId],
      `Entity "${ownerId}" at ${path} has an empty source sheet path.`
    );
    return;
  }
  if (resolveSheet && !resolveSheet(sheetPath)) {
    pushIssue(
      issues,
      'MISSING_SOURCE_SHEET',
      path,
      [ownerId, sheetPath],
      `Source sheet "${sheetPath}" referenced by "${ownerId}" (${path}) could not be resolved.`
    );
  }
}

function validateRosterRestrictions(
  mission: CampaignMissionDef,
  restrictions: Readonly<Record<string, readonly CampaignCommandId[]>>,
  path: string,
  issues: CampaignValidationIssue[]
): void {
  const allGranted = [
    ...mission.chapterPlans.buildings,
    ...mission.chapterPlans.units,
    ...mission.chapterPlans.research,
  ];
  for (const itemId of allGranted) {
    const allowed = restrictions[itemId];
    if (allowed && !allowed.includes(mission.commandId)) {
      pushIssue(
        issues,
        'INVALID_ROSTER_RESTRICTION',
        `${path}.chapterPlans`,
        [mission.id, itemId],
        `Mission "${mission.id}" grants "${itemId}", which is restricted to [${allowed.join(', ')}] and disallowed for "${mission.commandId}".`
      );
    }
  }
}

function validateCommandBlock(params: {
  readonly commandKey: CampaignCommandId;
  readonly command: CampaignCommandDef;
  readonly catalog: CampaignCatalog;
  readonly seenGlobalIds: Map<string, string>;
  readonly seenMissionIds: Map<string, CampaignMissionDef>;
  readonly seenHomeVisitIds: Map<string, CampaignCommandId>;
  readonly seenBroadcastIds: Set<string>;
  readonly resolveSheet?: (p: string) => boolean;
  readonly issues: CampaignValidationIssue[];
}): void {
  const {
    commandKey,
    command,
    catalog,
    seenGlobalIds,
    seenMissionIds,
    seenHomeVisitIds,
    seenBroadcastIds,
    resolveSheet,
    issues,
  } = params;
  const cmdPath = `commands.${commandKey}`;

  if (command.id !== commandKey) {
    pushIssue(
      issues,
      'INVALID_COMMAND_SET',
      `${cmdPath}.id`,
      [commandKey, command.id],
      `Command key "${commandKey}" does not match command.id "${command.id}".`
    );
  }
  registerUniqueId(seenGlobalIds, command.id, cmdPath, 'command', issues);
  validateSheetPath(command.sourceBook, command.id, `${cmdPath}.sourceBook`, resolveSheet, issues);

  // Home & 3 home visits (after missions 1, 4, 7)
  const expectedHomeId = `${commandKey}-home`;
  const homePath = `${cmdPath}.home`;
  if (command.home.id !== expectedHomeId || command.home.commandId !== commandKey) {
    pushIssue(
      issues,
      'INVALID_HOME_VISIT_UNLOCK',
      homePath,
      [command.home.id],
      `Command "${commandKey}" home must have id "${expectedHomeId}" and commandId "${commandKey}" (got "${command.home.id}" / "${command.home.commandId}").`
    );
  }
  registerUniqueId(seenGlobalIds, command.home.id, homePath, 'home', issues);
  validateFootprint(
    command.home.footprint.widthTiles,
    command.home.footprint.heightTiles,
    homePath,
    command.home.id,
    issues
  );
  validateSheetPath(command.home.sourceSheet, command.home.id, `${homePath}.sourceSheet`, resolveSheet, issues);

  const visits = command.home.visits;
  if (visits.length !== 3) {
    pushIssue(
      issues,
      'INVALID_HOME_VISIT_COUNT',
      `${homePath}.visits`,
      [command.home.id],
      `Command "${commandKey}" must define exactly 3 home visits (got ${visits.length}).`
    );
  }
  for (let vi = 0; vi < visits.length; vi++) {
    const visit = visits[vi];
    const visitPath = `${homePath}.visits[${vi}]`;
    const expectedVisitIdx = vi + 1;
    const expectedVisitId = `${commandKey}-visit-${expectedVisitIdx}`;
    const expectedUnlockMission =
      vi < CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS.length
        ? makeMissionId(commandKey, CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[vi])
        : '';

    registerUniqueId(seenGlobalIds, visit.id, visitPath, 'home visit', issues);
    seenHomeVisitIds.set(visit.id, commandKey);

    if (
      visit.id !== expectedVisitId ||
      visit.visitIndex !== expectedVisitIdx ||
      visit.homeId !== command.home.id ||
      visit.commandId !== commandKey
    ) {
      pushIssue(
        issues,
        'INVALID_HOME_VISIT_UNLOCK',
        visitPath,
        [visit.id],
        `Home visit at ${visitPath} must be "${expectedVisitId}" (index ${expectedVisitIdx}) bound to "${command.home.id}".`
      );
    }
    if (expectedUnlockMission && visit.unlockedAfterMissionId !== expectedUnlockMission) {
      pushIssue(
        issues,
        'INVALID_HOME_VISIT_UNLOCK',
        `${visitPath}.unlockedAfterMissionId`,
        [visit.id, visit.unlockedAfterMissionId],
        `Home visit "${visit.id}" must unlock after "${expectedUnlockMission}" (got "${visit.unlockedAfterMissionId}").`
      );
    }
    validateSheetPath(visit.sourceSheet, visit.id, `${visitPath}.sourceSheet`, resolveSheet, issues);
  }

  // 9 ordered missions
  if (command.missions.length !== 9) {
    pushIssue(
      issues,
      'INVALID_MISSION_COUNT',
      `${cmdPath}.missions`,
      [commandKey],
      `Command "${commandKey}" must define exactly 9 ordered missions (got ${command.missions.length}).`
    );
  }

  let prevDay = 0;
  for (let mi = 0; mi < command.missions.length; mi++) {
    const mission = command.missions[mi];
    const missionPath = `${cmdPath}.missions[${mi}]`;
    const expectedIndex = (mi + 1) as CampaignMissionIndex;
    const expectedId = `${commandKey}-${formatMissionNumber(Math.min(9, Math.max(1, expectedIndex)) as CampaignMissionIndex)}`;

    registerUniqueId(seenGlobalIds, mission.id, missionPath, 'mission', issues);
    seenMissionIds.set(mission.id, mission);

    if (mission.commandId !== commandKey) {
      pushIssue(
        issues,
        'INVALID_MISSION_ORDER',
        `${missionPath}.commandId`,
        [mission.id, mission.commandId],
        `Mission "${mission.id}" under "${commandKey}" has mismatched commandId "${mission.commandId}".`
      );
    }
    if (mission.index !== expectedIndex || mission.id !== expectedId) {
      pushIssue(
        issues,
        'INVALID_MISSION_ORDER',
        missionPath,
        [mission.id],
        `Mission at ${missionPath} must have index ${expectedIndex} and id "${expectedId}" (got index ${mission.index}, id "${mission.id}").`
      );
    }
    if (mission.day < 1 || mission.day > 12 || mission.day < prevDay) {
      pushIssue(
        issues,
        'INVALID_MISSION_ORDER',
        `${missionPath}.day`,
        [mission.id],
        `Mission "${mission.id}" day ${mission.day} must be in 1..12 and non-decreasing after day ${prevDay}.`
      );
    }
    prevDay = mission.day;

    const [minDur, maxDur] = mission.durationMinutes;
    if (!(minDur > 0 && maxDur >= minDur)) {
      pushIssue(
        issues,
        'INVALID_MISSION_ORDER',
        `${missionPath}.durationMinutes`,
        [mission.id],
        `Mission "${mission.id}" durationMinutes must satisfy 0 < min <= max (got [${minDur}, ${maxDur}]).`
      );
    }

    if (mission.economy.credits < 0 || mission.economy.alloy < 0) {
      pushIssue(
        issues,
        'INVALID_ECONOMY',
        `${missionPath}.economy`,
        [mission.id],
        `Mission "${mission.id}" starting economy cannot be negative (credits=${mission.economy.credits}, alloy=${mission.economy.alloy}).`
      );
    }

    // Home visit unlock alignment on missions 1, 4, 7
    const unlockPos = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS.indexOf(
      expectedIndex as (typeof CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS)[number]
    );
    if (unlockPos >= 0) {
      const expectedVisitId = `${commandKey}-visit-${unlockPos + 1}`;
      if (mission.unlocksHomeVisitId !== expectedVisitId) {
        pushIssue(
          issues,
          'INVALID_HOME_VISIT_UNLOCK',
          `${missionPath}.unlocksHomeVisitId`,
          [mission.id, mission.unlocksHomeVisitId ?? 'undefined'],
          `Mission "${mission.id}" must unlock home visit "${expectedVisitId}" (got "${mission.unlocksHomeVisitId ?? 'none'}").`
        );
      }
    } else if (mission.unlocksHomeVisitId) {
      pushIssue(
        issues,
        'INVALID_HOME_VISIT_UNLOCK',
        `${missionPath}.unlocksHomeVisitId`,
        [mission.id, mission.unlocksHomeVisitId],
        `Mission "${mission.id}" must not unlock a home visit (only missions 1, 4, and 7 unlock home visits).`
      );
    }

    // Shared ending unlock alignment on mission 9
    if (expectedIndex === 9) {
      if (mission.unlocksEndingId !== catalog.ending.id) {
        pushIssue(
          issues,
          'INVALID_ENDING',
          `${missionPath}.unlocksEndingId`,
          [mission.id, mission.unlocksEndingId ?? 'undefined'],
          `Mission 9 "${mission.id}" must unlock shared ending "${catalog.ending.id}".`
        );
      }
    } else if (mission.unlocksEndingId) {
      pushIssue(
        issues,
        'INVALID_ENDING',
        `${missionPath}.unlocksEndingId`,
        [mission.id, mission.unlocksEndingId],
        `Mission "${mission.id}" must not unlock ending "${mission.unlocksEndingId}" before mission 9.`
      );
    }

    // Broadcast references
    for (const [field, bId] of [
      ['broadcastBefore', mission.narrative.broadcastBefore],
      ['broadcastAfter', mission.narrative.broadcastAfter],
    ] as const) {
      if (bId && !seenBroadcastIds.has(bId)) {
        pushIssue(
          issues,
          'MISSING_REFERENCE',
          `${missionPath}.narrative.${field}`,
          [mission.id, bId],
          `Mission "${mission.id}" references missing broadcast "${bId}" in ${field}.`
        );
      }
    }

    validateSheetPath(mission.sourceSheet, mission.id, `${missionPath}.sourceSheet`, resolveSheet, issues);
    validateMapBoundary(mission.map, `${missionPath}.map`, mission.id, issues);
    validateRosterRestrictions(mission, catalog.progressionPolicy.factionRestrictions, missionPath, issues);
    validateScenarioInternals({
      scenarioId: mission.id,
      path: missionPath,
      objectives: mission.objectives,
      sideJobs: mission.sideJob ? [mission.sideJob] : [],
      retry: mission.retry,
      issues,
    });
  }
}

export function validateCampaignCatalog(
  catalog: CampaignCatalog,
  options: CampaignValidationOptions = {}
): CampaignValidationResult {
  const issues: CampaignValidationIssue[] = [];
  const { resolveSheet } = options;

  if (catalog.schemaVersion !== CAMPAIGN_CATALOG_SCHEMA_VERSION) {
    pushIssue(
      issues,
      'INVALID_SCHEMA_VERSION',
      'schemaVersion',
      [String(catalog.schemaVersion)],
      `Unsupported catalog schemaVersion ${String(catalog.schemaVersion)} (expected ${CAMPAIGN_CATALOG_SCHEMA_VERSION}).`
    );
  }

  // Root source docs coverage & resolution
  for (const requiredSheet of REQUIRED_ROOT_SHEETS) {
    const present =
      catalog.sourceDocs.includes(requiredSheet) ||
      catalog.ending.sourceSheets.includes(requiredSheet) ||
      catalog.broadcasts.some((b) => b.sourceSheet === requiredSheet);
    if (!present) {
      pushIssue(
        issues,
        'MISSING_SOURCE_SHEET',
        'sourceDocs',
        [requiredSheet],
        `Catalog is missing required canonical source document "${requiredSheet}".`
      );
    }
  }
  for (let i = 0; i < catalog.sourceDocs.length; i++) {
    validateSheetPath(catalog.sourceDocs[i], catalog.id, `sourceDocs[${i}]`, resolveSheet, issues);
  }

  // Broadcasts
  const seenGlobalIds = new Map<string, string>();
  const seenBroadcastIds = new Set<string>();
  for (let i = 0; i < catalog.broadcasts.length; i++) {
    const b = catalog.broadcasts[i];
    const bPath = `broadcasts[${i}]`;
    if (registerUniqueId(seenGlobalIds, b.id, bPath, 'broadcast', issues)) {
      seenBroadcastIds.add(b.id);
    }
    validateSheetPath(b.sourceSheet, b.id, `${bPath}.sourceSheet`, resolveSheet, issues);
  }
  for (const requiredBroadcast of CAMPAIGN_BROADCAST_ORDER) {
    if (!seenBroadcastIds.has(requiredBroadcast)) {
      pushIssue(
        issues,
        'INVALID_BROADCAST',
        'broadcasts',
        [requiredBroadcast],
        `Catalog is missing required shared broadcast "${requiredBroadcast}".`
      );
    }
  }

  // Commands count & exact canonical set
  const orderSet = new Set<string>();
  for (let i = 0; i < catalog.commandOrder.length; i++) {
    const cid = catalog.commandOrder[i];
    if (orderSet.has(cid)) {
      pushIssue(issues, 'DUPLICATE_ID', `commandOrder[${i}]`, [cid], `Duplicate command ID "${cid}" in commandOrder.`);
    }
    orderSet.add(cid);
  }
  const commandKeys = Object.keys(catalog.commands) as CampaignCommandId[];
  if (catalog.commandOrder.length !== 5 || commandKeys.length !== 5) {
    pushIssue(
      issues,
      'INVALID_COMMAND_COUNT',
      'commandOrder',
      [...catalog.commandOrder],
      `Campaign catalog must define exactly 5 commands (commandOrder=${catalog.commandOrder.length}, commands=${commandKeys.length}).`
    );
  }
  for (const expectedCmd of CAMPAIGN_COMMAND_ORDER) {
    if (!orderSet.has(expectedCmd) || !catalog.commands[expectedCmd]) {
      pushIssue(
        issues,
        'INVALID_COMMAND_SET',
        'commands',
        [expectedCmd],
        `Campaign catalog is missing canonical command "${expectedCmd}".`
      );
    }
  }

  // Validate each command, its home, visits, and 9 missions
  const seenMissionIds = new Map<string, CampaignMissionDef>();
  const seenHomeVisitIds = new Map<string, CampaignCommandId>();
  const missionAdjacency = new Map<string, readonly string[]>();

  for (const commandKey of commandKeys) {
    const command = catalog.commands[commandKey];
    if (!command) continue;
    validateCommandBlock({
      commandKey,
      command,
      catalog,
      seenGlobalIds,
      seenMissionIds,
      seenHomeVisitIds,
      seenBroadcastIds,
      resolveSheet,
      issues,
    });
  }

  // Second pass: prerequisite integrity (missing/orphan/cross-command/cycles) + cross-links + home-visit refs
  for (const commandKey of commandKeys) {
    const command = catalog.commands[commandKey];
    if (!command) continue;

    for (let vi = 0; vi < command.home.visits.length; vi++) {
      const visit = command.home.visits[vi];
      if (!seenMissionIds.has(visit.unlockedAfterMissionId)) {
        pushIssue(
          issues,
          'MISSING_REFERENCE',
          `commands.${commandKey}.home.visits[${vi}].unlockedAfterMissionId`,
          [visit.id, visit.unlockedAfterMissionId],
          `Home visit "${visit.id}" references missing mission "${visit.unlockedAfterMissionId}".`
        );
      }
    }

    for (let mi = 0; mi < command.missions.length; mi++) {
      const mission = command.missions[mi];
      const missionPath = `commands.${commandKey}.missions[${mi}]`;
      missionAdjacency.set(mission.id, mission.prerequisites);

      if (mission.index === 1 && mission.prerequisites.length > 0) {
        pushIssue(
          issues,
          'ORPHAN_PREREQUISITE',
          `${missionPath}.prerequisites`,
          [mission.id, ...mission.prerequisites],
          `Opening mission "${mission.id}" must not declare prerequisites (found: ${mission.prerequisites.join(', ')}).`
        );
      }
      if (mission.index > 1 && mission.prerequisites.length === 0) {
        pushIssue(
          issues,
          'ORPHAN_PREREQUISITE',
          `${missionPath}.prerequisites`,
          [mission.id],
          `Mission "${mission.id}" is orphaned from its command sequence: missing prerequisite on previous mission.`
        );
      }

      for (const prereqId of mission.prerequisites) {
        const target = seenMissionIds.get(prereqId);
        if (!target) {
          pushIssue(
            issues,
            'ORPHAN_PREREQUISITE',
            `${missionPath}.prerequisites`,
            [mission.id, prereqId],
            `Orphan prerequisite on mission "${mission.id}": prerequisite "${prereqId}" does not exist in catalog.`
          );
        } else if (target.commandId !== mission.commandId) {
          pushIssue(
            issues,
            'CROSS_COMMAND_PREREQUISITE',
            `${missionPath}.prerequisites`,
            [mission.id, prereqId],
            `Mission "${mission.id}" cannot depend on mission "${prereqId}" from another command ("${target.commandId}").`
          );
        }
      }

      if (mission.unlocksHomeVisitId && !seenHomeVisitIds.has(mission.unlocksHomeVisitId)) {
        pushIssue(
          issues,
          'MISSING_REFERENCE',
          `${missionPath}.unlocksHomeVisitId`,
          [mission.id, mission.unlocksHomeVisitId],
          `Mission "${mission.id}" references missing home visit "${mission.unlocksHomeVisitId}".`
        );
      }

      for (let li = 0; li < mission.crossLinks.length; li++) {
        const link = mission.crossLinks[li];
        const linkPath = `${missionPath}.crossLinks[${li}]`;
        if (link.targetMissionId === mission.id) {
          pushIssue(
            issues,
            'INVALID_CROSS_LINK',
            linkPath,
            [mission.id, link.targetMissionId],
            `Mission "${mission.id}" cannot cross-link to itself.`
          );
        } else if (!seenMissionIds.has(link.targetMissionId)) {
          pushIssue(
            issues,
            'MISSING_REFERENCE',
            linkPath,
            [mission.id, link.targetMissionId],
            `Mission "${mission.id}" cross-links to missing mission "${link.targetMissionId}".`
          );
        }
        if (link.runtimeDependency !== false) {
          pushIssue(
            issues,
            'INVALID_CROSS_LINK',
            linkPath,
            [mission.id, link.targetMissionId],
            `Cross-link from "${mission.id}" to "${link.targetMissionId}" must keep runtimeDependency: false.`
          );
        }
      }
    }
  }

  for (const cycle of detectDependencyCycles(missionAdjacency)) {
    pushIssue(
      issues,
      'PREREQUISITE_CYCLE',
      'commands',
      cycle,
      `Cycle detected in mission prerequisites: ${cycle.join(' -> ')}.`,
      cycle
    );
  }

  // Shared ending validation
  const ending = catalog.ending;
  if (ending.id !== CAMPAIGN_ENDING_ID) {
    pushIssue(
      issues,
      'INVALID_ENDING',
      'ending.id',
      [ending.id],
      `Shared ending ID must be "${CAMPAIGN_ENDING_ID}" (got "${ending.id}").`
    );
  }
  registerUniqueId(seenGlobalIds, ending.id, 'ending', 'ending', issues);
  validateMapBoundary(ending.map, 'ending.map', ending.id, issues);
  for (let i = 0; i < ending.sourceSheets.length; i++) {
    validateSheetPath(ending.sourceSheets[i], ending.id, `ending.sourceSheets[${i}]`, resolveSheet, issues);
  }

  if (ending.relayLegs.length !== RELAY_COMMAND_ORDER.length) {
    pushIssue(
      issues,
      'INVALID_ENDING',
      'ending.relayLegs',
      [ending.id],
      `Shared ending must define all 6 relay handoff legs (got ${ending.relayLegs.length}).`
    );
  }
  for (let i = 0; i < ending.relayLegs.length; i++) {
    const leg = ending.relayLegs[i];
    const legPath = `ending.relayLegs[${i}]`;
    const expectedCmd = RELAY_COMMAND_ORDER[i];
    if (leg.order !== i + 1 || (expectedCmd && leg.commandId !== expectedCmd)) {
      pushIssue(
        issues,
        'INVALID_ENDING',
        legPath,
        [ending.id, leg.commandId],
        `Relay leg ${i + 1} must be order ${i + 1} for "${expectedCmd ?? 'unknown'}" (got order ${leg.order}, command "${leg.commandId}").`
      );
    }
    if (leg.missionId && !seenMissionIds.has(leg.missionId)) {
      pushIssue(
        issues,
        'MISSING_REFERENCE',
        `${legPath}.missionId`,
        [ending.id, leg.missionId],
        `Ending relay leg ${leg.order} references missing mission "${leg.missionId}".`
      );
    }
  }

  for (const cmdId of CAMPAIGN_COMMAND_ORDER) {
    const roadChoice = ending.roadChoices[cmdId];
    const rcPath = `ending.roadChoices.${cmdId}`;
    if (!roadChoice) {
      pushIssue(
        issues,
        'INVALID_ENDING',
        rcPath,
        [ending.id, cmdId],
        `Shared ending is missing road passenger choice for command "${cmdId}".`
      );
      continue;
    }
    validateCoord(roadChoice.gridCoord, `${rcPath}.gridCoord`, cmdId, issues);
    if (roadChoice.options.length !== 2) {
      pushIssue(
        issues,
        'INVALID_ENDING',
        `${rcPath}.options`,
        [ending.id, cmdId],
        `Ending road choice for "${cmdId}" must define exactly 2 passenger options (got ${roadChoice.options.length}).`
      );
    }
    for (let oi = 0; oi < roadChoice.options.length; oi++) {
      registerUniqueId(
        seenGlobalIds,
        roadChoice.options[oi].id,
        `${rcPath}.options[${oi}]`,
        'ending lift option',
        issues
      );
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function validateCampaignScenario(
  scenario: CampaignScenarioContract,
  options: CampaignValidationOptions = {}
): CampaignValidationResult {
  const issues: CampaignValidationIssue[] = [];
  if (scenario.schemaVersion !== CAMPAIGN_SCENARIO_SCHEMA_VERSION) {
    pushIssue(
      issues,
      'INVALID_SCHEMA_VERSION',
      'schemaVersion',
      [String(scenario.schemaVersion)],
      `Unsupported scenario schemaVersion ${String(scenario.schemaVersion)} (expected ${CAMPAIGN_SCENARIO_SCHEMA_VERSION}).`
    );
  }
  if (!CAMPAIGN_COMMAND_ORDER.includes(scenario.commandId)) {
    pushIssue(
      issues,
      'MISSING_REFERENCE',
      'commandId',
      [scenario.id, scenario.commandId],
      `Scenario "${scenario.id}" references unknown commandId "${scenario.commandId}".`
    );
  }
  if (scenario.economy.credits < 0 || scenario.economy.alloy < 0) {
    pushIssue(
      issues,
      'INVALID_ECONOMY',
      'economy',
      [scenario.id],
      `Scenario "${scenario.id}" starting economy cannot be negative.`
    );
  }
  validateSheetPath(scenario.sourceSheet, scenario.id, 'sourceSheet', options.resolveSheet, issues);
  validateMapBoundary(scenario.map, 'map', scenario.id, issues);
  validateScenarioInternals({
    scenarioId: scenario.id,
    path: scenario.id,
    objectives: scenario.objectives,
    sideJobs: scenario.sideJobs,
    retry: scenario.retry,
    issues,
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function formatCampaignValidationIssues(issues: readonly CampaignValidationIssue[]): string {
  return issues
    .map((issue) => {
      const cycleSuffix = issue.cyclePath ? ` [cycle: ${issue.cyclePath.join(' -> ')}]` : '';
      return `[${issue.code}] ${issue.path}: ${issue.message}${cycleSuffix}`;
    })
    .join('\n');
}

export function assertValidCampaignCatalog(catalog: CampaignCatalog, options: CampaignValidationOptions = {}): void {
  const result = validateCampaignCatalog(catalog, options);
  if (!result.valid) {
    throw new Error(`Invalid campaign catalog:\n${formatCampaignValidationIssues(result.issues)}`);
  }
}

export function assertValidCampaignScenario(
  scenario: CampaignScenarioContract,
  options: CampaignValidationOptions = {}
): void {
  const result = validateCampaignScenario(scenario, options);
  if (!result.valid) {
    throw new Error(`Invalid campaign scenario "${scenario.id}":\n${formatCampaignValidationIssues(result.issues)}`);
  }
}
