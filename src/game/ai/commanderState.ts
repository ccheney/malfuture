// Private authority state. Guests only receive the effects of orders through
// unit snapshots. Restoring a commander must never run an extra perception,
// scoring, or command pass: all three have observable side effects.
import { AICommander } from '../ai.js';
import type { Simulation } from '../simulation.js';
import { decodeBase64, encodeBase64 } from '../storageManager.js';
import type { BattleOpening } from './battleOpenings.js';

const clocksAndMigration = [
  'thinkTimer',
  '_strategicTimer',
  '_elapsed',
  '_mcvFailCounts',
  'migrationPhase',
  '_relocationTarget',
  '_packingYardId',
  '_relocatingMcvId',
  '_hasDeployedOnce',
  '_lastDeployTime',
  '_transitStartedAt',
  '_lastTransitPos',
  '_needsBasinRecon',
];
const perception = [
  '_battles',
  '_enemyIntel',
  '_counterIntel',
  'timer',
  '_lastPerceiveTime',
  '_hasPerceived',
  'knownEnemyBuildings',
  'knownEnemyUnits',
  'knownNeutralGuards',
  'observedThreats',
  'inferredEnemySpawns',
  'inferredEnemyBases',
  '_relicMap',
  '_cacheMap',
  '_vaultMap',
  '_geoVentMap',
  '_stealthParkMap',
  '_cryoLeakMap',
  '_transformerMap',
  '_relayMap',
  '_landmarkMap',
  '_garrisonMap',
  '_bridgeMap',
  '_chokeMap',
  '_coverFieldMap',
  '_sacredSiteMap',
  '_waystationMap',
  '_cargoDropMap',
  '_scrapFieldMap',
  '_scrapBaselines',
  '_oasisPingMap',
  '_exploredCrystalAmount',
  '_exploredCrystalPeak',
  '_wreckageMap',
  '_crashedHulkMap',
  'knownRelics',
  'exposedRelics',
  'visibleRelics',
  'knownCaches',
  'knownVaults',
  'knownGeoVents',
  'knownStealthParks',
  'knownCryoLeaks',
  'knownTransformers',
  'knownRelays',
  'knownLandmarks',
  'knownGarrisons',
  'knownBridges',
  'knownChokes',
  'knownCoverFields',
  'knownSacredSites',
  'knownWaystations',
  'knownCargoDrops',
  'knownScrapFields',
  'knownOasisPings',
  'nomadicIntel',
  'doomsdayIntel',
  'waveSurvivalIntel',
  'gauntletIntel',
  'wonderPingTarget',
  'ionStormActive',
  'acidSurgeActive',
  '_wonderVictoryWasActive',
  '_nomadicCampAnchor',
  'knownWreckage',
  'knownCrashedHulks',
  'underAttack',
  'baseThreatPos',
  'recentDamageEvents',
  '_prevFriendlyHp',
];
const influence = [
  'worldSize',
  'threat',
  'control',
  'vulnerability',
  'resource',
  'flankCorridor',
  'cover',
  'highGround',
  '_walkable',
  '_baseWalkable',
  '_hoverWalkable',
  '_waterEdge',
  '_cellElev',
  '_friendlyMask',
  '_crystalGrid',
  '_scrapGrid',
  '_cachedWorldSize',
  '_crossingSig',
  '_lastKnownRelays',
  '_lastOasisPings',
  '_lastMapSize',
  '_lastUpdateTime',
  '_hasUpdated',
];
const strategy = [
  'personalityId',
  'openerId',
  '_evalTimer',
  '_hasEvaluated',
  '_marketCooldown',
  '_wonderCooldown',
  'lastGoal',
];
const economy = [
  '_savingForBuilding',
  '_savingForResearch',
  '_savingForYard',
  '_plannedSpot',
  '_unitProdTimer',
  '_preFactoryDroidsQueued',
  '_lastEarnedSample',
  '_waterFraction',
  '_brownoutShedIds',
  '_rallyTimer',
];
const tactics = [
  'waveTimer',
  'scoutTimer',
  'relayRetryCooldown',
  'vaultCooldown',
  'flankCooldown',
  'sapperCooldown',
  'doomsdayRaidCooldown',
  'morphCooldown',
  'stagingTicks',
  'lastWaveIds',
  'scoutingUnitIds',
  'scoutTargets',
  'activeDefendingIds',
  'sallyUnitIds',
  'retreatingUnitIds',
  'relayCaptureAssignments',
  'sacredCaptureAssignments',
  '_sacredRetryAt',
  'waystationCaptureAssignments',
  'landmarkCaptureAssignments',
  'garrisonAssignments',
  'chokeAssignments',
  'relicAssignments',
  '_coreRuns',
  'vaultRaidAssignments',
  'flankAssignments',
  'ambushUnitIds',
  'coverUnitIds',
  'leviathanEscortIds',
  'mcvEscortIds',
  'mcvInterceptIds',
  'kitingCooldowns',
  'scrapRouteCooldowns',
  'relayAvoidUntil',
  '_exploreLandmarks',
  '_visitedSectors',
  '_reconSweepHistory',
  '_factionTacticsState',
  '_activeCrisisState',
  '_stealthSweepTarget',
];

// Only the allowlisted data above may cross the save boundary. Constructor
// configuration, simulation pointers, render data and scratch buffers stay out.
type Fields = Record<string, unknown>;

function encode(value: unknown): unknown {
  if (value === undefined) return { $missing: true };
  if (typeof value === 'number' && !Number.isFinite(value)) return { $number: String(value) };
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Map) return { $map: Array.from(value, ([key, v]) => [key, encode(v)]) };
  if (value instanceof Set) return { $set: Array.from(value, encode) };
  if (Array.isArray(value)) return value.map(encode);
  if (value instanceof Int16Array || value instanceof Uint16Array) {
    // An unexplored crystal field is almost entirely sentinel values.
    const sentinel = value instanceof Int16Array ? -1 : 0;
    const pairs: number[] = [];
    for (let i = 0; i < value.length; i++) if (value[i] !== sentinel) pairs.push(i, value[i]);
    return { $pairs: pairs };
  }
  if (value instanceof Float32Array)
    return { $grid: encodeBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
  return fields(value, Object.keys(value));
}

function fields(source: object, keys: string[]): Fields {
  return Object.fromEntries(keys.map((key) => [key, encode(Reflect.get(source, key))]));
}

function decode(value: unknown, existing?: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => decode(v));
  const data = value as Fields;
  if (data.$missing === true) return undefined;
  if (typeof data.$number === 'string') return Number(data.$number);
  if (Array.isArray(data.$map)) return new Map(data.$map.map(([key, v]) => [key, decode(v)]));
  if (Array.isArray(data.$set)) return new Set(data.$set.map((v) => decode(v)));
  if (Array.isArray(data.$pairs) && (existing instanceof Int16Array || existing instanceof Uint16Array)) {
    existing.fill(existing instanceof Int16Array ? -1 : 0);
    for (let i = 0; i < data.$pairs.length; i += 2) existing[data.$pairs[i]] = data.$pairs[i + 1];
    return existing;
  }
  if (typeof data.$grid === 'string' && existing instanceof Float32Array) {
    // Fill the arrays in place to preserve the public layers dictionary.
    const bytes = decodeBase64(data.$grid);
    if (bytes.length === existing.byteLength)
      new Uint8Array(existing.buffer, existing.byteOffset, existing.byteLength).set(bytes);
    return existing;
  }
  // Keep the prototypes of BattleMemory, EnemyIntel and CoreRunHistory.
  if (existing && typeof existing === 'object' && Object.getPrototypeOf(existing) !== Object.prototype) {
    restoreFields(existing, data, Object.keys(existing));
    return existing;
  }
  return Object.fromEntries(Object.entries(data).map(([key, v]) => [key, decode(v)]));
}

function restoreFields(target: object, data: Fields, keys: string[]): void {
  for (const key of keys)
    if (Object.hasOwn(data, key)) Reflect.set(target, key, decode(data[key], Reflect.get(target, key)));
}

export interface SavedCommander {
  version: 1;
  team: number;
  clocks: Fields;
  perception: Fields;
  influence: Fields;
  strategy: Fields;
  economy: Fields;
  tactics: Fields;
  units: number[];
  buildings: number[];
  ownedGoals: number[];
  lastLoss: number;
  openings?: readonly BattleOpening[];
}

export function saveCommanders(sim: Simulation): SavedCommander[] {
  const states: SavedCommander[] = [];
  for (const ai of sim.aiControllers) {
    if (!(ai instanceof AICommander)) continue;
    const p = ai.perception;
    const ownedGoals: number[] = [];
    for (const [id, order] of ai.squads.relicAssignments) {
      if ('goal' in order && order.goal && order.goal === sim.unitById.get(id)?.moveGoal) ownedGoals.push(id);
    }
    states.push({
      version: 1,
      team: ai.team,
      clocks: fields(ai, clocksAndMigration),
      perception: fields(p, perception),
      influence: fields(ai.influenceMap, influence),
      strategy: fields(ai.brain, strategy),
      economy: fields(ai.economy, economy),
      tactics: fields(ai.squads, tactics),
      units: p._myUnits.map((u) => u.id),
      buildings: p._myBuildings.map((b) => b.id),
      ownedGoals,
      lastLoss: sim._recentLosses.indexOf(Reflect.get(p, '_lastOwnLoss')),
      openings: p._cachedSnapshot?.battleOpenings?.map((o) => ({ ...o })),
    });
  }
  return states;
}

export function restoreCommanders(sim: Simulation, states: SavedCommander[] = []): void {
  for (const state of states) {
    if (state?.version !== 1 || !Number.isInteger(state.team)) continue;
    const ai = sim.aiControllers.find((c) => c.team === state.team);
    if (!(ai instanceof AICommander)) continue;
    const p = ai.perception;
    const map = ai.influenceMap;
    restoreFields(ai, state.clocks, clocksAndMigration);
    restoreFields(p, state.perception, perception);
    restoreFields(map, state.influence, influence);
    restoreFields(ai.brain, state.strategy, strategy);
    restoreFields(ai.economy, state.economy, economy);
    restoreFields(ai.squads, state.tactics, tactics);

    for (const id of state.units) {
      const unit = sim.unitById.get(id);
      if (unit?.team === ai.team) p._myUnits.push(unit);
    }
    for (const id of state.buildings) {
      const building = sim.buildingById.get(id);
      if (building?.team === ai.team) p._myBuildings.push(building);
    }
    const loss = sim._recentLosses[state.lastLoss];
    if (loss?.team === ai.team) Reflect.set(p, '_lastOwnLoss', loss);
    if (p._hasPerceived) {
      p._lastFog = sim.getTeamFog(ai.team);
      p._cachedSnapshot = p._buildSnapshot();
      p._cachedSnapshot.battleOpenings = state.openings?.map((o) => ({ ...o }));
    }
    if (map._hasUpdated) {
      map._cachedMap = p.sim.map;
      map._lastFog = p._lastFog;
      map._lastBuildingGrid = sim.pathfinder.buildingGrid;
    }
    for (const id of state.ownedGoals) {
      const unit = sim.unitById.get(id);
      const order = ai.squads.relicAssignments.get(id);
      if (unit?.team === ai.team && unit.moveGoal && order && 'goal' in order) order.goal = unit.moveGoal;
    }
    ai.personalityId = ai.brain.personalityId;
    ai.knownEnemyBuildings = p.knownEnemyBuildings;
    ai.knownEnemyUnits = p.knownEnemyUnits;
    ai.observedThreats = p._cachedSnapshot?.observedThreats ?? p.observedThreats;
    ai.lastGoal = ai.brain.lastGoal;
  }
}
