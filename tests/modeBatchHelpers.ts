import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import type { AICommander } from '../src/game/ai.js';
import type { AIFogLike, AISimulationLike } from '../src/game/ai/perception.js';
import { BUILDINGS, SIM_DT, normalizeGauntletConfig } from '../src/game/config.js';
import { generateMap, type GameMapLike } from '../src/game/mapGen.js';
import {
  PlaybackController,
  REPLAY_SIM_VERSION,
  ReplayManager,
  computeSimCheckpointHash,
  resolveMatchWinner,
  type ReplayData,
  type ReplaySimLike,
} from '../src/game/replayManager.js';
import { ReplayEventTracker, buildReplaySummary } from '../src/game/replaySession.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import type { DisasterSystem } from '../src/game/disasterSystem.js';
import type { HazardSystem } from '../src/game/hazardSystem.js';
import type { RelicSystem } from '../src/game/relicSystem.js';
import {
  Simulation,
  type SimBuildingState,
  type SimMap,
  type SimulationOptions,
  type SimulationSlot,
} from '../src/game/simulation.js';
import type { StrategySystem } from '../src/game/strategySystem.js';
import type { WaveSurvivalSystem } from '../src/game/waveSurvivalSystem.js';
import type { WorldMechanics } from '../src/game/worldMechanics.js';
import type {
  GameModeId,
  GauntletConfig,
  MonolithSiegeConfig,
  NomadicConfig,
  SiegeConfig,
  SuperweaponRaceConfig,
} from '../src/game/types.js';
import {
  NetSession,
  type LobbySlot,
  type LobbyState,
  type NetMatchStartPayload,
  type NetSessionOptions,
  type SimulationLike,
} from '../src/net/netSync.js';
import { HoloCommsController } from '../src/ui/holoComms.js';
import { HUDController, type HudSimLike } from '../src/ui/hud.js';
import type { MinimapSimLike } from '../src/ui/minimap.js';
import type { ObserverHud } from '../src/ui/observerHud.js';
import { createFakeElement, installGlobalFakeDom, type FakeElement, type GlobalDomHarness } from './testDom.js';
import {
  assertNoNaNsInSim,
  buildReplayHeaderTeams,
  createMockGuestRoom,
  createMockHostSession,
  deepClone,
  makeTwoPeerMesh,
  makeWebMcpCaller,
  stepTicks,
} from './testModeHelpers.js';

export { buildReplayHeaderTeams };

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

export function readProjectFile(...segments: string[]): string {
  return fs.readFileSync(path.join(ROOT_DIR, ...segments), 'utf8');
}

export function asSimMap(map: SimMap | GameMapLike): SimMap {
  return map as unknown as SimMap;
}

export function asReplaySim(sim: Simulation): ReplaySimLike {
  return sim as unknown as ReplaySimLike;
}

export function asAiSim(sim: Simulation): AISimulationLike {
  return sim as unknown as AISimulationLike;
}

export function asHudSim(sim: Simulation): HudSimLike {
  return sim as unknown as HudSimLike;
}

export function asMinimapSim(sim: Simulation): MinimapSimLike {
  return sim as unknown as MinimapSimLike;
}

export function asNetSim(sim: Simulation): SimulationLike {
  return sim as unknown as SimulationLike;
}

export function asObserverSim(sim: Simulation): Parameters<ObserverHud['update']>[0] {
  return sim as unknown as Parameters<ObserverHud['update']>[0];
}

export function getStrategy(sim: Simulation): StrategySystem {
  return sim.strategy as unknown as StrategySystem;
}

export type WaveSurvivalTestView = Pick<WaveSurvivalSystem, keyof WaveSurvivalSystem> & {
  _beginTelegraph(wave: number): void;
  _enterLull(durationSec: number): void;
  _assignUnitDirective(unit: unknown, flankSide: number, force?: boolean): void;
  _updateDirectorUnitAI(dt: number): void;
};

export function getWaveSurvival(sim: Simulation): WaveSurvivalTestView {
  assert.ok(sim.waveSurvival, 'expected sim.waveSurvival to be active');
  return sim.waveSurvival as unknown as WaveSurvivalTestView;
}

export function getDisasters(sim: Simulation): DisasterSystem {
  return sim.disasters as unknown as DisasterSystem;
}

export function getHazards(sim: Simulation): HazardSystem {
  return sim.hazards as unknown as HazardSystem;
}

export function getWorldMechanics(sim: Simulation): WorldMechanics {
  return sim.worldMechanics as unknown as WorldMechanics;
}

export function getRelics(sim: Simulation): RelicSystem {
  return sim.relics as unknown as RelicSystem;
}

export function advanceWonderStrict(
  sim: Simulation,
  team: number,
  buildingId: number
): { ok: true; buildingId: number; stage: number; ascendanceActive: boolean } {
  const res = getStrategy(sim).advanceWonder(team, buildingId);
  assert.ok(res && typeof res === 'object', `expected advanceWonder(${team}, ${buildingId}) to succeed`);
  return res;
}

export function checkpointHash(sim: Simulation): string {
  return computeSimCheckpointHash(asReplaySim(sim));
}

export function matchWinner(sim: Simulation): ReturnType<typeof resolveMatchWinner> {
  return resolveMatchWinner(sim as unknown as Parameters<typeof resolveMatchWinner>[0]);
}

export function getAiCommander(sim: Simulation, team: number): AICommander | undefined {
  return sim.aiControllers.find((c) => c.team === team) as AICommander | undefined;
}

export function createFakeFog(opts: { alwaysVisible?: boolean } = {}): AIFogLike & {
  isEntityVisibleToTeam: () => boolean;
  isBuildingVisibleToTeam: () => boolean;
  isVisible: () => boolean;
} {
  const alwaysVisible = opts.alwaysVisible ?? false;
  return {
    isWorldVisible: () => alwaysVisible,
    isWorldExplored: () => alwaysVisible,
    isEntityVisibleToTeam: () => alwaysVisible,
    isBuildingVisibleToTeam: () => alwaysVisible,
    isVisible: () => alwaysVisible,
  };
}

export type ModeSimBaseOpts = Omit<Partial<SimulationOptions>, 'map'> & {
  map?: SimMap | GameMapLike | null;
};

export interface MonolithSimOpts extends ModeSimBaseOpts {
  players?: number;
  siegeSplit?: string;
}

export function makeMonolithSlots(defCount: number, atkCount: number, difficulty = 'hard'): SimulationSlot[] {
  const slots: SimulationSlot[] = [];
  const defFactions = ['ironbloom', 'aurelia'] as const;
  const atkFactions = ['glassbone', 'rustborn', 'chitin'] as const;
  for (let i = 0; i < defCount; i++) {
    slots.push({
      isHuman: false,
      faction: defFactions[i % defFactions.length],
      difficulty,
      siegeRole: 'defender',
      allianceTeam: 1,
    });
  }
  for (let i = 0; i < atkCount; i++) {
    slots.push({
      isHuman: false,
      faction: atkFactions[i % atkFactions.length],
      difficulty,
      siegeRole: 'attacker',
      allianceTeam: 2,
    });
  }
  return slots;
}

function createModeSimulation(
  map: SimMap | GameMapLike,
  opts: ModeSimBaseOpts,
  seed: number,
  modeSpecific: Partial<SimulationOptions>
): Simulation {
  return new Simulation(asSimMap(map), {
    enableAI: opts.enableAI ?? false,
    seed,
    difficulty: opts.difficulty ?? 'hard',
    dayNightEnabled: opts.dayNightEnabled ?? false,
    weatherEnabled: opts.weatherEnabled ?? false,
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.isNetClient !== undefined ? { isNetClient: opts.isNetClient } : {}),
    ...modeSpecific,
  });
}

export function makeMonolithSim(opts: MonolithSimOpts = {}): Simulation {
  const seed = opts.seed ?? 19901;
  const mapId = opts.mapId || 'monolith_citadel';
  const slots = opts.slots ?? undefined;
  const players = opts.players ?? (slots ? slots.length : undefined);
  const siegeSplit =
    opts.siegeSplit ??
    (slots
      ? `${slots.filter((s) => s.siegeRole === 'defender').length}v${slots.filter((s) => s.siegeRole === 'attacker').length}`
      : undefined);
  const map =
    opts.map ||
    generateMap(
      mapId,
      seed,
      (players || siegeSplit
        ? { ...(players ? { players } : {}), ...(siegeSplit ? { siegeSplit } : {}) }
        : undefined) as Parameters<typeof generateMap>[2]
    );
  const monolithSiegeConfig: Partial<MonolithSiegeConfig> = {
    siegeDurationSec: 1200,
    citadelTier: 'standard',
    defenderResources: 'boosted',
    ...(opts.monolithSiegeConfig || {}),
  };
  return createModeSimulation(map, opts, seed, {
    gameMode: 'monolith_siege',
    monolithSiegeConfig,
  });
}

export function destroyBuildingsWhere(
  sim: Simulation,
  team: number,
  predicate: (b: SimBuildingState) => boolean
): void {
  for (const b of sim.buildings) {
    if (b && b.team === team && b.hp > 0 && predicate(b)) {
      b.hp = 0;
    }
  }
  sim._cleanupDead();
  sim._checkVictory();
}

export function breachOuterBailey(sim: Simulation, keepFraction = 0.5): void {
  const baseline = sim.monolithSiege?.outerBaileyBaseline || [];
  const killCount = Math.max(1, Math.ceil(baseline.length * (1 - keepFraction)));
  for (let i = 0; i < killCount && i < baseline.length; i++) {
    const b = sim.buildingById?.get(baseline[i].id) || sim.buildings.find((item) => item && item.id === baseline[i].id);
    if (b) b.hp = 0;
  }
  sim._cleanupDead();
}

export function clearLocalReservesAround(
  sim: Simulation,
  cx: number,
  cz: number,
  vitrixR = 66,
  scrapR = 66,
  scale = 0
): void {
  const cs = sim.crystalSim;
  const rTiles = Math.ceil(vitrixR / TILE_SIZE);
  const ctx = Math.floor(cx / TILE_SIZE);
  const ctz = Math.floor(cz / TILE_SIZE);
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    const tz = ctz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      const tx = ctx + dx;
      if (tx < 0 || tx >= MAP_SIZE) continue;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      if (Math.hypot(wx - cx, wz - cz) <= vitrixR) {
        const idx = tz * MAP_SIZE + tx;
        if (scale <= 0) {
          cs.amount[idx] = 0;
          cs.variant[idx] = 0;
        } else {
          cs.amount[idx] = Math.floor(cs.amount[idx] * scale);
        }
      }
    }
  }
  for (const n of sim.map.seepNodes || []) {
    const wx = (n.tx + 0.5) * TILE_SIZE;
    const wz = (n.tz + 0.5) * TILE_SIZE;
    if (Math.hypot(wx - cx, wz - cz) <= vitrixR) {
      n.reserve = scale <= 0 ? 0 : Math.floor((n.reserve || 0) * scale);
    }
  }
  cs._dirty = true;
  cs.rebuildRenderData();
  for (const sf of sim.scrapFields || []) {
    if (sf && Math.hypot(sf.x - cx, sf.z - cz) <= scrapR) {
      sf.amount = scale <= 0 ? 0 : Math.floor((sf.amount || 0) * scale);
    }
  }
}

export function deployStartingMcv(sim: Simulation, team = 0, ticks = 45): SimBuildingState {
  const mcv = sim.units.find((u) => u.team === team && u.type === 'mcv');
  assert.ok(mcv, `team ${team} has starting MCV`);
  const yard = sim.deployMcv(team, mcv.id);
  assert.ok(yard, `team ${team} MCV deployed into Yard`);
  stepTicks(sim, ticks);
  return yard;
}

export function placeClusteredBuilding(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['placeBuilding']>[1],
  anchor: { tx: number; tz: number; x: number; z: number },
  maxWorldDist = 11.5
): SimBuildingState | null {
  const maxTileR = Math.ceil(maxWorldDist / TILE_SIZE);
  const def = BUILDINGS[type];
  const cand: Array<{ tx: number; tz: number; d: number }> = [];
  for (let dz = -maxTileR; dz <= maxTileR; dz++) {
    for (let dx = -maxTileR; dx <= maxTileR; dx++) {
      if (dx === 0 && dz === 0) continue;
      const tx = anchor.tx + dx;
      const tz = anchor.tz + dz;
      if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 5 || tz >= MAP_SIZE - 5) continue;
      const wx = (tx + (def?.w || 2) * 0.5) * TILE_SIZE;
      const wz = (tz + (def?.h || 2) * 0.5) * TILE_SIZE;
      const d = Math.hypot(wx - anchor.x, wz - anchor.z);
      if (d <= maxWorldDist) cand.push({ tx, tz, d });
    }
  }
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand) {
    const b = sim.placeBuilding(team, type, c.tx, c.tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    if (b) return b;
  }
  return null;
}

function searchRingTiles(
  anchorTx: number,
  anchorTz: number,
  minRadius: number,
  maxRadius: number,
  minBound: number,
  maxBound: number,
  predicate: (tx: number, tz: number) => boolean
): { tx: number; tz: number } | null {
  for (let r = minRadius; r <= maxRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      const edgeRow = Math.abs(dz) === r;
      const stepX = edgeRow ? 1 : r * 2 || 1;
      for (let dx = -r; dx <= r; dx += stepX) {
        const tx = anchorTx + dx;
        const tz = anchorTz + dz;
        if (tx < minBound || tz < minBound || tx >= maxBound || tz >= maxBound) continue;
        if (predicate(tx, tz)) return { tx, tz };
      }
    }
  }
  return null;
}

export function findWalkableTileNear(
  map: GameMapLike,
  startTx: number,
  startTz: number,
  minRadius = 0,
  maxRadius = 24
): { tx: number; tz: number; x: number; z: number } {
  const size = map.size || 128;
  const hit = searchRingTiles(startTx, startTz, minRadius, maxRadius, 4, size - 4, (tx, tz) => {
    return map.walkGrid[tz * size + tx] === 1;
  });
  const tx = hit ? hit.tx : startTx;
  const tz = hit ? hit.tz : startTz;
  return { tx, tz, x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE };
}

export function findFreePlacementSpot(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['canPlaceBuilding']>[1],
  anchor?: { tx: number; tz: number } | null,
  minRadius = 2,
  maxRadius = 24
): { tx: number; tz: number } | null {
  assert.ok(BUILDINGS[type], `building def exists for ${type}`);
  const yard = anchor || sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const anchorTx = yard ? yard.tx : Math.floor(MAP_SIZE / 2);
  const anchorTz = yard ? yard.tz : Math.floor(MAP_SIZE / 2);
  return searchRingTiles(anchorTx, anchorTz, minRadius, maxRadius, 2, MAP_SIZE - 5, (tx, tz) =>
    sim.canPlaceBuilding(team, type, tx, tz, { free: true, ignoreInfluence: true })
  );
}

export interface NomadicSimOpts extends ModeSimBaseOpts {
  players?: number;
}

export function makeNomadicSim(opts: NomadicSimOpts = {}): Simulation {
  const seed = opts.seed ?? 2040;
  const mapId = opts.mapId || 'caravan_wastes';
  const players = opts.players ?? (opts.slots ? opts.slots.length : 2);
  const map = opts.map || generateMap(mapId, seed, { players });
  const nomadicConfig: Partial<NomadicConfig> = {
    depletionRate: 'extreme',
    suddenDeathMcv: true,
    maxYardCount: 1,
    buildingCap: 12,
    packDurationSec: 4.0,
    salvageRefundMult: 0.85,
    ...(opts.nomadicConfig || {}),
  };
  return createModeSimulation(map, opts, seed, {
    gameMode: 'nomadic_mcv',
    nomadicConfig,
  });
}

export interface DoomsdaySimOpts extends ModeSimBaseOpts {
  players?: number;
}

export function makeDoomsdaySim(opts: DoomsdaySimOpts = {}): Simulation {
  const seed = opts.seed ?? 2090;
  const mapId = opts.mapId || 'rustbasin';
  const players = opts.players ?? (opts.slots ? opts.slots.length : 2);
  const map = opts.map || generateMap(mapId, seed, { players });
  const superweaponConfig: Partial<SuperweaponRaceConfig> = {
    economyPace: 'fast',
    catalystCap: 2,
    catalystCooldownSec: 45,
    wonderCountdownSec: 150,
    globalTelemetry: true,
    ...(opts.superweaponConfig || {}),
  };
  return createModeSimulation(map, opts, seed, {
    gameMode: 'superweapon_race',
    superweaponConfig,
  });
}

export function placeBuildingNearTeam(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['placeBuilding']>[1],
  options: Parameters<Simulation['placeBuilding']>[4] = { free: true, instant: true },
  anchor?: { tx: number; tz: number } | null
): SimBuildingState | null {
  const yard = anchor || sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const baseTx = yard ? yard.tx : Math.floor(MAP_SIZE / 2);
  const baseTz = yard ? yard.tz : Math.floor(MAP_SIZE / 2);
  let placed: SimBuildingState | null = null;
  searchRingTiles(baseTx, baseTz, 3, 28, 2, MAP_SIZE - 5, (tx, tz) => {
    if (!sim.canPlaceBuilding(team, type, tx, tz)) return false;
    placed = sim.placeBuilding(team, type, tx, tz, options);
    return Boolean(placed);
  });
  if (placed) return placed;
  for (let r = 4; r <= 30; r += 2) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 5 || tz >= MAP_SIZE - 5) continue;
        const placed = sim.placeBuilding(team, type, tx, tz, {
          ignoreInfluence: true,
          ...options,
        });
        if (placed) return placed;
      }
    }
  }
  return null;
}

export function makeGauntletSlots(playerCount = 1, loadoutFaction = 'aurelia'): SimulationSlot[] {
  const slots: SimulationSlot[] = [];
  for (let i = 0; i < playerCount; i++) {
    slots.push({
      isHuman: true,
      name: `Commander ${i + 1}`,
      faction: i === 0 ? loadoutFaction : 'ironbloom',
      difficulty: 'normal',
      allianceTeam: 1,
      colorIndex: i,
    });
  }
  slots.push({
    isHuman: false,
    name: 'Hostile Garrison',
    faction: 'glassbone',
    difficulty: 'hard',
    allianceTeam: 2,
    colorIndex: playerCount,
  });
  return slots;
}

export interface GauntletSimOpts extends ModeSimBaseOpts {
  operationId?: string;
  loadout?: GauntletConfig['loadout'];
  players?: number;
  gauntletScript?: unknown;
  useDefaultSlots?: boolean;
}

export function makeGauntletSim(opts: GauntletSimOpts = {}): Simulation {
  const seed = opts.seed ?? 21401;
  const operationId = opts.operationId || opts.gauntletConfig?.operationId || 'gauntlet_blackout';
  const mapId = opts.mapId || operationId;
  const players = opts.players ?? 1;
  const map = opts.map || generateMap(mapId, seed, { players });
  if (opts.gauntletScript !== undefined) {
    (map as unknown as { gauntletScript?: unknown }).gauntletScript = opts.gauntletScript;
  }
  const gauntletConfig = normalizeGauntletConfig({
    operationId,
    loadout: opts.loadout || 'combined_arms',
    difficulty: (opts.difficulty as GauntletConfig['difficulty'] | undefined) || 'standard',
    ...(opts.gauntletConfig || {}),
  });
  const slots = opts.slots ?? (opts.useDefaultSlots === false ? undefined : makeGauntletSlots(players));
  return createModeSimulation(map, { ...opts, enableAI: opts.enableAI ?? true, ...(slots ? { slots } : {}) }, seed, {
    gameMode: 'tactical_gauntlet',
    gauntletConfig,
  });
}

export function makeSiegeSlots(
  playerCount: number,
  opts: { isHuman?: boolean; difficulty?: string } = {}
): SimulationSlot[] {
  const { isHuman = true, difficulty = 'brutal' } = opts;
  const factions = ['ironbloom', 'aurelia', 'glassbone', 'rustborn'] as const;
  const slots: SimulationSlot[] = [];
  for (let i = 0; i < playerCount; i++) {
    slots.push({
      isHuman,
      faction: factions[i % factions.length],
      allianceTeam: 1,
      difficulty,
    });
  }
  slots.push({
    isHuman: false,
    isWaveDirector: true,
    faction: 'chitin',
    allianceTeam: 99,
  });
  return slots;
}

export interface WaveSimOpts extends ModeSimBaseOpts {
  players?: number;
}

export function makeWaveSurvivalSim(opts: WaveSimOpts = {}): Simulation {
  const seed = opts.seed ?? 77;
  const mapId = opts.mapId || 'bastion_caldera';
  const slots =
    opts.slots ??
    (opts.players !== undefined
      ? makeSiegeSlots(opts.players, { isHuman: true, difficulty: opts.difficulty ?? 'hard' })
      : undefined);
  const map = opts.map || generateMap(mapId, seed, slots ? { players: slots.length } : undefined);
  const siegeConfig: Partial<SiegeConfig> = {
    variant: 'holdout_15',
    difficulty: 'standard',
    defeatRule: 'essential',
    ...(opts.siegeConfig || {}),
  };
  return createModeSimulation(map, { ...opts, ...(slots ? { slots } : {}) }, seed, {
    gameMode: 'siege_protocol',
    siegeConfig,
  });
}

export function killUnitAndCheckVictory(sim: Simulation, unit: { hp: number }): void {
  unit.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
}

export function killDirectorUnits(sim: Simulation): void {
  for (const u of sim.units) {
    if (u && sim.teams[u.team]?.isWaveDirector && u.hp > 0) {
      sim.damageUnit(u, u.hp + 9999, { team: 0, kind: 'building' });
    }
  }
  sim._cleanupDead();
}

export function assertNoNaNsInModeSim(sim: Simulation, label: string): void {
  assertNoNaNsInSim(sim, label);
  if (sim.nomadic) {
    const ns = sim.nomadic.getState();
    assert.ok(Number.isFinite(ns.elapsedSec), `${label}: nomadic elapsedSec finite`);
    assert.ok(Number.isFinite(ns.totalRelocations), `${label}: nomadic totalRelocations finite`);
    assert.ok(Number.isFinite(ns.director.nextOasisBloomIn), `${label}: nextOasisBloomIn finite`);
    for (const o of ns.activeOases) {
      assert.ok(Number.isFinite(o.x) && Number.isFinite(o.z), `${label}: oasis ${o.id} finite coords`);
    }
  }
  if (sim.doomsday) {
    const tel = sim.doomsday.getState(-1);
    assert.ok(Number.isFinite(tel.elapsedSec), `${label}: doomsday elapsedSec finite`);
    assert.ok(Number.isFinite(tel.wonderVictory.timeLeft), `${label}: wonderVictory.timeLeft finite`);
    for (const tm of tel.teams) {
      if (tm.nextReadySec !== null) {
        assert.ok(Number.isFinite(tm.nextReadySec), `${label}: team ${tm.team} nextReadySec finite`);
      }
      for (const c of tm.cannons) {
        assert.ok(Number.isFinite(c.cooldownRemaining), `${label}: cannon ${c.buildingId} cooldown finite`);
        assert.ok(Number.isFinite(c.chargeProgress), `${label}: cannon ${c.buildingId} chargeProgress finite`);
      }
    }
    for (const s of tel.pendingStrikes) {
      assert.ok(
        Number.isFinite(s.delayRemaining) && Number.isFinite(s.x) && Number.isFinite(s.z),
        `${label}: strike ${s.id} finite`
      );
    }
  }
  if (sim.tacticalGauntlet) {
    const st = sim.tacticalGauntlet.getState();
    assert.ok(Number.isFinite(st.elapsedSec) && st.elapsedSec >= 0, `${label}: elapsedSec finite`);
    assert.ok(Number.isFinite(st.preservationPct), `${label}: preservationPct finite`);
    assert.ok(st.aliveSquadCount >= 0, `${label}: aliveSquadCount >= 0`);
  }
  if (sim.waveSurvival?.getSnapshot) {
    const ws = sim.waveSurvival.getSnapshot();
    assert.ok(Number.isFinite(ws.wave), `${label}: ws.wave finite`);
    assert.ok(Number.isFinite(ws.phaseTimeLeft), `${label}: ws.phaseTimeLeft finite`);
    assert.ok(Number.isFinite(ws.timeToNextWave), `${label}: ws.timeToNextWave finite`);
    assert.ok(Number.isFinite(ws.score), `${label}: ws.score finite`);
    assert.ok(Number.isFinite(ws.remainingHostiles), `${label}: ws.remainingHostiles finite`);
  }
}

export interface MultiPeerMesh {
  hostNet: NetSession;
  guests: Array<{ peerId: string; net: NetSession; room: NonNullable<NetSessionOptions['room']> }>;
  connectGuests(): void;
  disconnectGuest(index: number): void;
}

export function makeMultiPeerMesh(
  hostCallsign = 'HostCmdr',
  guestCallsigns: string[] = ['Guest1'],
  roomCode = 'MULTI-SYNC'
): MultiPeerMesh {
  const peerSessions = new Map<string, NetSession>();
  const hostPeers = new Map<string, { peerId: string; callsign: string }>();
  let hostNet!: NetSession;

  const hostRoom = {
    localPeerId: 'peer-host',
    peers: hostPeers,
    getPeers: () => [...hostPeers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 15,
    setMaxPeers() {},
    setInMatch() {},
    close() {},
    send(peerId: string, msg: Record<string, unknown>) {
      const g = peerSessions.get(peerId);
      if (g) g.room.onMessage?.('peer-host', deepClone(msg));
      return true;
    },
    broadcast(msg: Record<string, unknown>, excludePeerId: string | null = null) {
      let sent = 0;
      for (const [pid, g] of peerSessions.entries()) {
        if (pid === excludePeerId) continue;
        g.room.onMessage?.('peer-host', deepClone(msg));
        sent++;
      }
      return sent;
    },
    sendToHost: () => false,
  };

  hostNet = createMockHostSession(hostRoom, hostCallsign, roomCode);

  const guests = guestCallsigns.map((callsign, i) => {
    const pid = `peer-guest-${i + 1}`;
    const guestRoom = createMockGuestRoom(
      pid,
      () => hostNet.callsign,
      (msg) => hostNet.room.onMessage?.(pid, msg),
      15
    );
    const g = new NetSession({ room: guestRoom, callsign });
    g.role = 'guest';
    g.roomCode = roomCode;
    peerSessions.set(pid, g);
    hostPeers.set(pid, { peerId: pid, callsign });
    return { peerId: pid, net: g, room: guestRoom };
  });

  return {
    hostNet,
    guests,
    connectGuests() {
      for (const g of guests) {
        g.room.onPeerJoined?.({ peerId: 'peer-host', callsign: hostCallsign });
      }
    },
    disconnectGuest(index: number) {
      const g = guests[index];
      hostPeers.delete(g.peerId);
      peerSessions.delete(g.peerId);
      hostNet.room.onPeerLeft?.(g.peerId, 'closed');
    },
  };
}

export interface ModeP2PMesh {
  hostNet: NetSession;
  guestNet: NetSession;
  connectGuest(notifyHost?: boolean): void;
}

export function makeModeP2PMesh(
  hostCallsign = 'HostCommander',
  guestCallsign = 'GuestCommander',
  roomCode = 'MODE-E2E'
): ModeP2PMesh {
  const { hostNet, guestNet } = makeTwoPeerMesh(hostCallsign, guestCallsign, roomCode);
  return {
    hostNet,
    guestNet,
    connectGuest(notifyHost = false) {
      if (!hostNet.lobbyState) hostNet._peerToSlot.set('peer-guest', 1);
      guestNet.room.onPeerJoined?.({ peerId: 'peer-host', callsign: hostCallsign });
      if (notifyHost) {
        hostNet.room.onPeerJoined?.({ peerId: 'peer-guest', callsign: guestCallsign });
      }
    },
  };
}

export function runHostGuestSnapshotSync(
  hostSim: Simulation,
  guestSim: Simulation,
  opts: {
    steps?: number;
    ticksPerStep?: number;
    hostCallsign?: string;
    guestCallsign?: string;
    roomCode?: string;
    onStep?: (stepIndex: number, hostNet: NetSession, guestNet: NetSession) => void;
  } = {}
): { mesh: ModeP2PMesh; seq: number } {
  const steps = opts.steps ?? 20;
  const ticksPerStep = opts.ticksPerStep ?? 20;
  const mesh = makeModeP2PMesh(opts.hostCallsign, opts.guestCallsign, opts.roomCode);
  mesh.connectGuest();
  let seq = 0;
  let lastSnap: unknown = null;
  mesh.guestNet.onSnapshot = (snap) => {
    seq++;
    lastSnap = reconstructFullNetSnapshot(
      lastSnap as Parameters<typeof reconstructFullNetSnapshot>[0],
      snap as Parameters<typeof reconstructFullNetSnapshot>[1]
    );
    guestSim.applyNetSnapshot(lastSnap as Parameters<Simulation['applyNetSnapshot']>[0], 0);
  };
  mesh.hostNet.broadcastSnapshot(asNetSim(hostSim), { force: true, now: 1000 });
  for (let step = 0; step < steps; step++) {
    stepTicks(hostSim, ticksPerStep);
    opts.onStep?.(step, mesh.hostNet, mesh.guestNet);
    mesh.hostNet.broadcastSnapshot(asNetSim(hostSim), { now: 1000 + (step + 1) * 100 });
  }
  assert.ok(seq >= steps, `expected at least ${steps} snapshots synced, got ${seq}`);
  const baseSnap = deepClone(hostSim.packNetSnapshot(0));
  stepTicks(hostSim, ticksPerStep);
  const deltaSnap = deepClone(hostSim.packNetSnapshot(0, baseSnap));
  assert.equal((deltaSnap as unknown as { delta?: boolean }).delta, true, 'delta snapshot has delta=true');
  const rebuilt = reconstructFullNetSnapshot(baseSnap, deltaSnap);
  assert.equal(guestSim.applyNetSnapshot(rebuilt, 100), true, 'guest applies reconstructed delta');
  return { mesh, seq };
}

export async function runReplaySeekRoundtrip(opts: {
  recSim: Simulation;
  pbSim: Simulation;
  header: Record<string, unknown>;
  totalTicks: number;
  seekTicks: number[];
  checkpointInterval?: number;
  label: string;
  onTick?: (tick: number, sim: Simulation, recorder: ReplayManager) => void;
}): Promise<{ imported: ReplayData; playback: PlaybackController }> {
  const checkpointInterval = opts.checkpointInterval ?? 200;
  const rec = new ReplayManager();
  const trk = new ReplayEventTracker();
  rec.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    dayNightEnabled: false,
    weatherEnabled: false,
    teams: buildReplayHeaderTeams(opts.recSim),
    ...opts.header,
  } as Parameters<ReplayManager['startRecording']>[0]);
  rec.recordCheckpoint(0, checkpointHash(opts.recSim));

  for (let t = 0; t < opts.totalTicks; t++) {
    opts.onTick?.(t, opts.recSim, rec);
    opts.recSim.step(SIM_DT);
    for (const ev of trk.collect(opts.recSim)) rec.recordEvent(ev);
    rec.advanceTick(opts.recSim.tick);
    if (opts.recSim.tick % checkpointInterval === 0) {
      rec.recordCheckpoint(opts.recSim.tick, checkpointHash(opts.recSim));
    }
  }

  const rawReplay = rec.stopRecording(opts.recSim.tick, buildReplaySummary(opts.recSim));
  const imported = await rec.importReplayData(await rec.exportReplayBytes(rawReplay));
  const mismatches: unknown[] = [];
  const playback = new PlaybackController(imported, {
    sim: asReplaySim(opts.pbSim),
    speed: 4,
    onCheckpointMismatch: (info) => {
      mismatches.push(info);
    },
  });

  for (const targetTick of opts.seekTicks) {
    playback.seekToTick(targetTick);
  }
  assert.deepEqual(mismatches, [], `${opts.label}: zero checkpoint mismatches across Replay v2 seeks`);
  assert.equal(checkpointHash(playback.sim as unknown as Simulation), checkpointHash(opts.recSim));
  assertNoNaNsInModeSim(playback.sim as unknown as Simulation, `${opts.label}-replay-seek-end`);
  return { imported, playback };
}

export async function assertWebMcpModeIsolation(
  omittedField: string,
  modesToCheck: GameModeId[] = ['skirmish', 'siege_protocol', 'superweapon_race', 'nomadic_mcv', 'monolith_siege']
): Promise<void> {
  const factories: Record<GameModeId, () => Simulation> = {
    skirmish: () =>
      new Simulation(generateMap('rustbasin', 101), {
        enableAI: false,
        seed: 101,
      }),
    siege_protocol: () =>
      makeWaveSurvivalSim({
        mapId: 'bastion_caldera',
        seed: 202,
        players: 1,
        siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential', graceSec: 10 },
      }),
    superweapon_race: () =>
      makeDoomsdaySim({
        mapId: 'rustbasin',
        seed: 303,
        players: 2,
      }),
    nomadic_mcv: () =>
      makeNomadicSim({
        mapId: 'caravan_wastes',
        seed: 404,
        players: 2,
        nomadicConfig: { depletionRate: 'fast', suddenDeathMcv: true, buildingCap: 12 },
      }),
    monolith_siege: () =>
      makeMonolithSim({
        mapId: 'monolith_citadel',
        seed: 505,
        slots: makeMonolithSlots(1, 1, 'hard'),
      }),
    tactical_gauntlet: () =>
      makeGauntletSim({
        operationId: 'gauntlet_blackout',
        seed: 606,
        enableAI: false,
        players: 1,
      }),
  };

  for (const mode of modesToCheck) {
    const sim = factories[mode]();
    const mcp = makeWebMcpCaller({ getSim: () => sim, getLocalTeam: () => 0 });
    mcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
    const status = await mcp.call('get_match_status');
    const tac = await mcp.call('get_tactical_snapshot');
    const tacMatch = (tac.match || {}) as Record<string, unknown>;
    if (mode === 'skirmish') {
      assert.equal('gameMode' in status, false, `skirmish get_match_status omits gameMode`);
      assert.equal('gameMode' in tacMatch, false, `skirmish get_tactical_snapshot.match omits gameMode`);
    } else {
      assert.equal(status.gameMode, mode, `${mode} get_match_status exposes gameMode`);
    }
    assert.equal(omittedField in status, false, `${mode} get_match_status omits ${omittedField}`);
    assert.equal(omittedField in tac, false, `${mode} get_tactical_snapshot omits ${omittedField}`);
    mcp.bridge.destroy();
  }
}

export class FakeSyncRoom {
  _peersMap: Map<string, FakeSyncRoom>;
  localPeerId: string;
  roomCode: string;
  peers: Map<string, { peerId: string; callsign: string }>;
  inMatch: boolean;
  onPeerJoined: ((peer: { peerId: string; callsign?: string }) => void) | null;
  onPeerLeft: ((peer: { peerId: string }) => void) | null;
  onMessage: ((fromPeerId: string, msg: Record<string, unknown>) => void) | null;

  constructor(peersMap: Map<string, FakeSyncRoom>, localId: string, roomCode = 'MALF-SYNC') {
    this._peersMap = peersMap;
    this.localPeerId = localId;
    this.roomCode = roomCode;
    this.peers = new Map();
    this.inMatch = false;
    this.onPeerJoined = null;
    this.onPeerLeft = null;
    this.onMessage = null;
    peersMap.set(localId, this);
  }

  setInMatch(v: boolean): void {
    this.inMatch = Boolean(v);
  }

  setMaxPeers(): void {}

  getPeers(): Array<{ peerId: string; callsign: string }> {
    return [...this.peers.values()];
  }

  getRttMs(): number {
    return 12;
  }

  getStatus(): { snapNegotiated: boolean; dataChannelOpenMs: number; state: string } {
    return { snapNegotiated: true, dataChannelOpenMs: 8, state: 'connected' };
  }

  async hostRoom(): Promise<{ roomCode: string; peerId: string }> {
    this.peers.clear();
    this._peersMap.set(this.localPeerId, this);
    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }

  async joinRoom(code: string, callsign = 'Guest'): Promise<{ roomCode: string; peerId: string }> {
    this.roomCode = code || this.roomCode;
    this.peers.clear();
    this._peersMap.set(this.localPeerId, this);
    const host = [...this._peersMap.values()].find((r) => r.localPeerId !== this.localPeerId);
    if (host) {
      host.peers.set(this.localPeerId, { peerId: this.localPeerId, callsign });
      this.peers.set(host.localPeerId, { peerId: host.localPeerId, callsign: 'Host' });
      this.onPeerJoined?.({ peerId: host.localPeerId, callsign: 'Host' });
      host.onPeerJoined?.({ peerId: this.localPeerId, callsign });
    }
    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }

  send(peerId: string, payload: Record<string, unknown>): boolean {
    const dest = this._peersMap.get(peerId);
    if (!dest) return false;
    dest.onMessage?.(this.localPeerId, deepClone(payload));
    return true;
  }

  sendToHost(payload: Record<string, unknown>): boolean {
    const host = [...this._peersMap.values()].find((r) => r.localPeerId !== this.localPeerId);
    if (!host) return false;
    host.onMessage?.(this.localPeerId, deepClone(payload));
    return true;
  }

  broadcast(payload: Record<string, unknown>, excludePeerId: string | null = null): number {
    let count = 0;
    for (const [pid, r] of this._peersMap.entries()) {
      if (pid === this.localPeerId || pid === excludePeerId) continue;
      r.onMessage?.(this.localPeerId, deepClone(payload));
      count++;
    }
    return count;
  }

  close(): void {
    this._peersMap.delete(this.localPeerId);
  }

  asNetRoom(): NonNullable<NetSessionOptions['room']> {
    return this as unknown as NonNullable<NetSessionOptions['room']>;
  }
}

export interface RecordingCanvasCtxResult {
  ctx: CanvasRenderingContext2D;
  calls: Array<{ op: string; args: unknown[] }>;
  texts: string[];
}

export function createRecordingCanvasCtx(): RecordingCanvasCtxResult {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const texts: string[] = [];
  const backing: Record<string, unknown> = {};
  const ctx = new Proxy(backing, {
    get(target, prop: string | symbol) {
      if (typeof prop === 'symbol') return target[prop as unknown as string];
      if (prop in target) return target[prop];
      if (prop === 'fill' || prop === 'stroke') {
        return (...args: unknown[]) => {
          const styleKey = prop === 'fill' ? 'fillStyle' : 'strokeStyle';
          calls.push({ op: prop, args: [target[styleKey], ...args] });
        };
      }
      if (prop === 'fillText' || prop === 'strokeText') {
        return (t: unknown, ...rest: unknown[]) => {
          texts.push(String(t));
          calls.push({ op: prop, args: [t, ...rest] });
        };
      }
      if (prop === 'createImageData') {
        return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      }
      if (prop === 'getImageData') {
        return (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        });
      }
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
        return () => ({ addColorStop() {} });
      }
      if (prop === 'measureText') {
        return (t: unknown) => ({ width: String(t).length * 5 });
      }
      return (...args: unknown[]) => {
        calls.push({ op: prop, args });
      };
    },
    set(target, prop: string | symbol, value: unknown) {
      if (typeof prop === 'string') target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, texts };
}

function enableInnerHtmlParsing(el: FakeElement): FakeElement {
  let raw = '';
  const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() {
      return raw;
    },
    set(v: string) {
      raw = String(v ?? '');
      el.children.length = 0;
      if (!raw.trim()) return;
      const stack: FakeElement[] = [el];
      const tagRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g;
      let match: RegExpExecArray | null;
      while ((match = tagRe.exec(raw))) {
        const isClose = match[1] === '/';
        const tagName = match[2].toLowerCase();
        const attrStr = match[3] || '';
        if (isClose) {
          for (let i = stack.length - 1; i >= 1; i--) {
            if (stack[i].tagName.toLowerCase() === tagName) {
              stack.length = i;
              break;
            }
          }
          continue;
        }
        const node = createFakeElement(tagName);
        const attrRe = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
        let am: RegExpExecArray | null;
        while ((am = attrRe.exec(attrStr))) {
          const k = am[1];
          const val = am[2] ?? '';
          if (k === 'class') node.className = val;
          else if (k === 'id') node.id = val;
          else if (k === 'checked') node.checked = true;
          else if (k === 'hidden') node.hidden = true;
          else if (k !== '/') node.setAttribute(k, val);
        }
        stack[stack.length - 1].appendChild(node);
        if (!voidTags.has(tagName) && !attrStr.trim().endsWith('/')) {
          stack.push(node);
        }
      }
    },
  });
  return el;
}

export interface ModeLobbyDomHarness extends GlobalDomHarness {
  get(id: string): FakeElement;
  query(sel: string): FakeElement;
  getCreatedCount(): number;
}

export function installModeLobbyDom(
  opts: {
    includeMonolith?: boolean;
    includeGauntlet?: boolean;
    includeNomadic?: boolean;
    includeDoomsday?: boolean;
    includeSiege?: boolean;
    extraSetup?: (harness: GlobalDomHarness) => void;
  } = {}
): ModeLobbyDomHarness {
  let createdCount = 0;
  const harness = installGlobalFakeDom({
    extraDocument: {
      createElement: (tag: string) => {
        createdCount++;
        return createFakeElement(tag);
      },
    },
  });
  const { reg } = harness;

  const lobbyGamemodeToggle = reg('lobby-gamemode-toggle');
  for (const [id, gm, sel] of [
    ['btn-gamemode-skirmish', 'skirmish', 'true'],
    ['btn-gamemode-siege', 'siege_protocol', 'false'],
    ['btn-gamemode-monolith', 'monolith_siege', 'false'],
    ['btn-gamemode-doomsday', 'superweapon_race', 'false'],
    ['btn-gamemode-nomadic', 'nomadic_mcv', 'false'],
    ['btn-gamemode-gauntlet', 'tactical_gauntlet', 'false'],
  ] as const) {
    const b = reg(id, 'button');
    b.dataset.gameMode = gm;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', sel);
    lobbyGamemodeToggle.appendChild(b);
  }

  const lobbyMapTabs = reg('lobby-map-tabs');
  for (const [id, cat] of [
    ['tab-map-survival', 'survival'],
    ['tab-map-gauntlet', 'gauntlet'],
    ['tab-map-2p', '2'],
    ['tab-map-3p', '3'],
    ['tab-map-4p', '4'],
    ['tab-map-6p', '6'],
    ['tab-map-procedural', 'procedural'],
  ] as const) {
    const t = reg(id, 'button');
    t.dataset.category = cat;
    t.setAttribute('role', 'tab');
    lobbyMapTabs.appendChild(t);
  }

  const skirmishDialog = reg('skirmish-dialog', 'dialog');
  skirmishDialog.append(
    lobbyGamemodeToggle,
    lobbyMapTabs,
    reg('lobby-subtitle', 'p'),
    reg('lobby-history-badge'),
    reg('btn-front-multiplayer', 'button'),
    reg('btn-front-host-online', 'button'),
    reg('lobby-roster-count'),
    reg('lobby-roster-list'),
    reg('lobby-team-presets'),
    reg('lobby-map-cards'),
    reg('lobby-summary-pill'),
    reg('lobby-prebuilt-panel'),
    reg('lobby-procedural-panel'),
    reg('proc-seed', 'input'),
    reg('proc-players-group'),
    reg('proc-theme', 'select'),
    reg('proc-resources', 'select'),
    reg('proc-urban', 'select'),
    reg('proc-water', 'select'),
    reg('lobby-spawn-legend'),
    reg('lobby-preview-badge'),
    reg('lobby-preview-name'),
    reg('lobby-preview-tag'),
    reg('lobby-preview-desc'),
    reg('lobby-preview-specs'),
    reg('lobby-map-preview', 'canvas'),
    reg('lobby-faction-brief'),
    reg('lobby-credits-group'),
    enableInnerHtmlParsing(reg('lobby-mutators-host')),
    reg('btn-deploy-skirmish', 'button'),
    reg('btn-guided-skirmish', 'button')
  );
  for (const [id, tag] of [
    ['mp-bar', 'div'],
    ['mp-offline-card', 'div'],
    ['mp-live-bar', 'div'],
    ['mp-roster-section', 'div'],
    ['mp-roster-list', 'div'],
    ['mp-room-code-badge', 'div'],
    ['mp-status-pill', 'div'],
    ['mp-offline-hint', 'div'],
    ['mp-guest-wait-label', 'div'],
    ['btn-mp-ready', 'button'],
    ['btn-mp-launch', 'button'],
  ] as const) {
    skirmishDialog.appendChild(reg(id, tag));
  }
  const theaterPanel = createFakeElement('div');
  theaterPanel.className = 'lobby-theater-panel';
  const optionsPanel = createFakeElement('div');
  optionsPanel.className = 'lobby-options-panel';
  skirmishDialog.append(theaterPanel, optionsPanel);
  const includeWrap = reg('lobby-siege-include-wrap', 'label');
  includeWrap.hidden = true;
  const includeCb = reg('lobby-siege-include-skirmish', 'input');
  includeCb.type = 'checkbox';
  includeWrap.appendChild(includeCb);
  skirmishDialog.appendChild(includeWrap);

  const endgameDialog = reg('endgame-dialog', 'dialog');
  reg('endgame-kicker');
  reg('endgame-title');
  reg('endgame-subtitle');
  reg('endgame-hero-teams');
  reg('endgame-stats');
  reg('endgame-siege-coop');
  reg('endgame-siege-coop-rows');
  reg('endgame-debrief').hidden = true;
  reg('endgame-grade-col');
  reg('endgame-grade-letter');
  reg('endgame-grade-scale');
  reg('btn-endgame-new-seed', 'button');
  const btnEndgameSwap = reg('btn-endgame-swap-sides', 'button');
  btnEndgameSwap.hidden = true;
  reg('btn-endgame-continue-endless', 'button').hidden = true;
  reg('btn-endgame-play-again', 'button');
  endgameDialog.appendChild(btnEndgameSwap);

  reg('observer-hud-root');
  reg('replay-briefing-overlay');

  if (opts.includeMonolith) {
    const panel = reg('lobby-monolith-panel', 'section');
    panel.hidden = true;
    reg('lobby-monolith-hint', 'span');
    const roleGroup = reg('monolith-role-group');
    for (const role of ['defender', 'attacker']) {
      const b = createFakeElement('button');
      b.dataset.monolithRole = role;
      roleGroup.appendChild(b);
    }
    roleGroup.appendChild(reg('btn-monolith-swap-sides', 'button'));
    const durGroup = reg('monolith-duration-group');
    for (const dur of ['900', '1200', '1500']) {
      const b = createFakeElement('button');
      b.dataset.monolithDuration = dur;
      durGroup.appendChild(b);
    }
    for (const field of ['monolith-role', 'monolith-duration', 'monolith-tier']) reg(`${field}-desc`, 'p');
    const tierGroup = reg('monolith-tier-group');
    for (const tier of ['standard', 'fortified']) {
      const b = createFakeElement('button');
      b.dataset.monolithTier = tier;
      tierGroup.appendChild(b);
    }
    reg('monolith-siege-pill', 'section').hidden = true;
    reg('monolith-role-badge', 'span');
    reg('monolith-phase-badge', 'span');
    reg('monolith-clock-timer', 'span');
    reg('monolith-clock-progress', 'div');
    reg('monolith-clock-fill', 'i');
    reg('monolith-outer-bar', 'div');
    reg('monolith-outer-fill', 'i');
    reg('monolith-outer-text', 'span');
    reg('monolith-keep-bar', 'div');
    reg('monolith-keep-fill', 'i');
    reg('monolith-keep-text', 'span');
  }

  if (opts.includeGauntlet) {
    const panel = reg('lobby-gauntlet-panel', 'section');
    panel.hidden = true;
    reg('lobby-gauntlet-hint', 'span');
    const opGroup = reg('gauntlet-operation-group');
    for (const op of ['gauntlet_blackout', 'gauntlet_cryo_pass', 'gauntlet_causeway']) {
      const b = createFakeElement('button');
      b.dataset.gauntletOperation = op;
      opGroup.appendChild(b);
    }
    const loadoutGroup = reg('gauntlet-loadout-group');
    for (const lo of ['combined_arms', 'stealth_specops', 'heavy_breacher']) {
      const b = createFakeElement('button');
      b.dataset.gauntletLoadout = lo;
      loadoutGroup.appendChild(b);
    }
    const diffGroup = reg('gauntlet-difficulty-group');
    for (const d of ['standard', 'hard', 'brutal']) {
      const b = createFakeElement('button');
      b.dataset.gauntletDifficulty = d;
      diffGroup.appendChild(b);
    }
    const coopGroup = reg('gauntlet-coop-group');
    for (const p of ['1', '2']) {
      const b = createFakeElement('button');
      b.dataset.gauntletPlayers = p;
      coopGroup.appendChild(b);
    }
    for (const field of ['gauntlet-operation', 'gauntlet-loadout', 'gauntlet-difficulty', 'gauntlet-players']) {
      reg(`${field}-desc`, 'p');
    }
    const app = reg('app');
    reg('match-clock');
    reg('btn-home', 'button');
    reg('btn-harv', 'button');
    reg('btn-salv', 'button');
    reg('btn-army', 'button');
    reg('btn-tech', 'button');
    reg('production-grid');
    reg('powers-bar');
    for (const cls of ['build-tabs', 'sidebar-footer', 'ribbon-resources']) {
      const el = createFakeElement('div');
      el.className = cls;
      app.appendChild(el);
    }
    reg('gauntlet-objectives-pill', 'section').hidden = true;
    reg('gauntlet-op-badge', 'span');
    reg('gauntlet-medal-badge', 'span');
    reg('gauntlet-skydrop-badge', 'span').hidden = true;
    reg('gauntlet-clock-timer', 'span');
    reg('gauntlet-objectives-list');
    reg('gauntlet-checkpoints-row').hidden = true;
    reg('gauntlet-squad-panel', 'section').hidden = true;
    reg('gauntlet-squad-count', 'span');
    reg('btn-gauntlet-select-all', 'button');
    reg('gauntlet-squad-list');
    const btnNextOp = reg('btn-endgame-next-operation', 'button');
    btnNextOp.hidden = true;
    endgameDialog.appendChild(btnNextOp);
  }

  if (opts.includeNomadic) {
    const panel = reg('lobby-nomadic-panel', 'section', 'lobby-panel lobby-nomadic-panel');
    panel.hidden = true;
    const hint = reg('lobby-nomadic-hint', 'span');
    const depGroup = reg('nomadic-depletion-group');
    for (const dep of ['fast', 'extreme']) {
      const b = createFakeElement('button');
      b.className = dep === 'fast' ? 'lobby-seg-btn active' : 'lobby-seg-btn';
      b.dataset.nomadicDepletion = dep;
      depGroup.appendChild(b);
    }
    const sdGroup = reg('nomadic-sudden-death-group');
    for (const sd of ['on', 'off']) {
      const b = createFakeElement('button');
      b.className = sd === 'on' ? 'lobby-seg-btn active' : 'lobby-seg-btn';
      b.dataset.nomadicSuddenDeath = sd;
      sdGroup.appendChild(b);
    }
    const capGroup = reg('nomadic-cap-group');
    for (const cap of ['10', '14', '20']) {
      const b = createFakeElement('button');
      b.className = cap === '14' ? 'lobby-seg-btn active' : 'lobby-seg-btn';
      b.dataset.nomadicCap = cap;
      capGroup.appendChild(b);
    }
    panel.append(hint, depGroup, sdGroup, capGroup);
    for (const field of ['nomadic-depletion', 'nomadic-cap', 'nomadic-suddendeath']) reg(`${field}-desc`, 'p');

    reg('ui-overlay', 'canvas');
    const pill = reg('nomadic-caravan-pill', 'section', 'pl nomadic-caravan-pill', {
      'data-status': 'settled',
      'data-reserve-tone': 'ok',
    });
    pill.hidden = true;
    const statusEl = reg('nomadic-caravan-status', 'span');
    const footprintEl = reg('nomadic-caravan-footprint', 'span');
    const actionBtn = reg('nomadic-action-btn', 'button');
    const actionKey = reg('nomadic-action-key', 'span');
    actionKey.textContent = 'U';
    const actionLabel = reg('nomadic-action-label', 'span');
    actionLabel.textContent = 'PACK';
    actionBtn.append(actionKey, actionLabel);
    const intBar = reg('nomadic-integrity-bar', 'div');
    const intFill = reg('nomadic-integrity-fill', 'i');
    intBar.appendChild(intFill);
    const intText = reg('nomadic-integrity-text', 'span');
    const resBar = reg('nomadic-reserve-bar', 'div');
    const resFill = reg('nomadic-reserve-fill', 'i');
    resBar.appendChild(resFill);
    const resText = reg('nomadic-reserve-text', 'span');
    pill.append(statusEl, footprintEl, actionBtn, intBar, intText, resBar, resText);
  }

  if (opts.includeDoomsday) {
    const panel = reg('lobby-doomsday-panel', 'section');
    panel.hidden = true;
    const hint = reg('lobby-doomsday-hint', 'span');
    const paceGroup = reg('doomsday-pace-group');
    for (const p of ['fast', 'overdrive']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.doomsdayPace = p;
      paceGroup.appendChild(b);
    }
    const capGroup = reg('doomsday-cap-group');
    for (const c of ['1', '2', 'unlimited']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.doomsdayCap = c;
      capGroup.appendChild(b);
    }
    const cdGroup = reg('doomsday-cooldown-group');
    for (const cd of ['30', '45', '60']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.doomsdayCooldown = cd;
      cdGroup.appendChild(b);
    }
    const wonderGroup = reg('doomsday-wonder-group');
    for (const w of ['120', '150', '240']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.doomsdayWonder = w;
      wonderGroup.appendChild(b);
    }
    panel.append(
      capGroup,
      reg('doomsday-cap-desc', 'p'),
      paceGroup,
      reg('doomsday-pace-desc', 'p'),
      cdGroup,
      reg('doomsday-cooldown-desc', 'p'),
      wonderGroup,
      reg('doomsday-wonder-desc', 'p'),
      hint
    );
    skirmishDialog.appendChild(panel);
  }

  if (opts.includeSiege) {
    const panel = reg('lobby-siege-panel', 'section');
    panel.hidden = true;
    const hint = reg('lobby-siege-hint', 'span');
    const variantGroup = reg('siege-variant-group');
    for (const v of ['endless', 'holdout_15', 'holdout_20']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.siegeVariant = v;
      variantGroup.appendChild(b);
    }
    const diffGroup = reg('siege-difficulty-group');
    for (const d of ['standard', 'hard', 'brutal', 'nightmare']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.siegeDifficulty = d;
      diffGroup.appendChild(b);
    }
    const defeatGroup = reg('siege-defeat-group');
    for (const def of ['essential', 'all_buildings']) {
      const b = createFakeElement('button');
      b.className = 'lobby-seg-btn';
      b.dataset.siegeDefeat = def;
      defeatGroup.appendChild(b);
    }
    panel.append(
      variantGroup,
      reg('siege-variant-desc', 'p'),
      diffGroup,
      reg('siege-difficulty-desc', 'p'),
      defeatGroup,
      reg('siege-defeat-desc', 'p'),
      hint
    );
    skirmishDialog.appendChild(panel);
  }

  opts.extraSetup?.(harness);

  return {
    ...harness,
    get(id: string): FakeElement {
      const el = harness.byId.get(id);
      assert.ok(el, `missing fake DOM element #${id}`);
      return el;
    },
    query(sel: string): FakeElement {
      const el = (globalThis.document as unknown as { querySelector(s: string): FakeElement | null }).querySelector(
        sel
      );
      assert.ok(el, `missing fake DOM element matching ${sel}`);
      return el;
    },
    getCreatedCount: () => createdCount,
  };
}

export interface DoomsdayHudHarness {
  hud: HUDController;
  stackEl: FakeElement;
  alertEl: FakeElement;
  rowsEl: FakeElement;
  jumped: Array<{ x: number; z: number }>;
  restore(): void;
}

export function installDoomsdayHudHarness(): DoomsdayHudHarness {
  const dom = installGlobalFakeDom();
  const stackEl = createFakeElement('aside');
  const alertEl = createFakeElement('span');
  const rowsEl = createFakeElement('div');
  const jumped: Array<{ x: number; z: number }> = [];
  const hud = Object.create(HUDController.prototype) as HUDController;
  hud._domCache = Object.create(null);
  hud._doomsdayRowPool = [];
  hud.doomsdayStackEl = stackEl as unknown as HTMLElement;
  hud.doomsdayAlertEl = alertEl as unknown as HTMLElement;
  hud.doomsdayRowsEl = rowsEl as unknown as HTMLElement;
  hud.cb = {
    onJumpToTarget: (pos: { x: number; z: number }) => jumped.push(pos),
    onUiClick() {},
  };
  return {
    hud,
    stackEl,
    alertEl,
    rowsEl,
    jumped,
    restore() {
      dom.restore();
    },
  };
}

export interface HoloCommsDomHarness {
  holoRoot: FakeElement;
  titleEl: FakeElement;
  subtitleEl: FakeElement;
  factionEl: FakeElement;
  signalEl: FakeElement;
  canvasEl: FakeElement;
  restore(): void;
}

export function installHoloCommsDom(): HoloCommsDomHarness {
  const g = globalThis as Record<string, unknown>;
  const prevRaf = g.requestAnimationFrame;
  const prevCancelRaf = g.cancelAnimationFrame;
  const dom = installGlobalFakeDom();
  const holoRoot = dom.reg('holo-comms-panel', 'aside');
  const titleEl = createFakeElement('div');
  titleEl.className = 'holo-comms-title';
  const subtitleEl = createFakeElement('div');
  subtitleEl.className = 'holo-comms-subtitle';
  const factionEl = createFakeElement('span');
  factionEl.className = 'holo-comms-faction';
  const signalEl = createFakeElement('span');
  signalEl.className = 'holo-comms-signal';
  const canvasEl = createFakeElement('canvas');
  canvasEl.className = 'holo-comms-canvas';
  canvasEl.getContext = () => null;
  holoRoot.append(canvasEl, titleEl, subtitleEl, factionEl, signalEl);
  g.requestAnimationFrame = () => 0;
  g.cancelAnimationFrame = () => {};
  return {
    holoRoot,
    titleEl,
    subtitleEl,
    factionEl,
    signalEl,
    canvasEl,
    restore() {
      dom.restore();
      g.requestAnimationFrame = prevRaf;
      g.cancelAnimationFrame = prevCancelRaf;
    },
  };
}

export function assertFairAiCommander(sim: Simulation, team = 1): AICommander {
  const ai = getAiCommander(sim, team);
  assert.ok(ai, `Team ${team} AI controller initialized`);
  assert.equal(ai.incomeMult, 1.0);
  assert.equal(ai.buildRateMult, 1.0);
  return ai;
}

export function makeFfaSlots(opts: { humanFirst?: boolean; difficulty?: string } = {}): SimulationSlot[] {
  const factions = ['ironbloom', 'aurelia', 'glassbone', 'rustborn'] as const;
  return factions.map((faction, i) => ({
    isHuman: Boolean(opts.humanFirst && i === 0),
    faction,
    ...(opts.difficulty && !(opts.humanFirst && i === 0) ? { difficulty: opts.difficulty } : {}),
    allianceTeam: i + 1,
  }));
}

export function makeTwoPlayerHumanMpSlots(
  opts: { guestFaction?: string; guestAlliance?: number } = {}
): Array<Omit<LobbySlot, 'aiDifficulty' | 'faction'> & { faction: string }> {
  return [
    {
      slotIndex: 0,
      type: 'human',
      peerId: 'p1',
      name: 'Host',
      faction: 'ironbloom',
      allianceTeam: 1,
      colorIndex: 0,
      ready: true,
    },
    {
      slotIndex: 1,
      type: 'human',
      peerId: 'p2',
      name: 'Guest',
      faction: opts.guestFaction ?? 'glassbone',
      allianceTeam: opts.guestAlliance ?? 2,
      colorIndex: 1,
      ready: false,
    },
  ];
}

export function createNetSimFromMatchStart(
  p: NetMatchStartPayload,
  fallbackMapId: string,
  opts: { isGuest?: boolean; enableAI?: boolean; players?: number } = {}
): Simulation {
  const cfg = p.matchConfig as unknown as Partial<SimulationOptions> & { mapId?: string };
  const map = generateMap(cfg.mapId || fallbackMapId, p.mapSeed, opts.players ? { players: opts.players } : undefined);
  return new Simulation(asSimMap(map), {
    ...cfg,
    seed: p.mapSeed,
    localTeam: p.localTeam,
    isNetClient: opts.isGuest ?? false,
    enableAI: opts.enableAI ?? false,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
}

export function wireAndLaunchMultiPeerMatch(
  mesh: MultiPeerMesh,
  fallbackMapId: string,
  opts: { hostEnableAI?: boolean; players?: number } = {}
): {
  hostSim: Simulation;
  guestSims: Map<string, Simulation>;
  startPayloads: Map<string, NetMatchStartPayload>;
} {
  const startPayloads = new Map<string, NetMatchStartPayload>();
  let hostSim: Simulation | null = null;
  const guestSims = new Map<string, Simulation>();
  mesh.hostNet.onMatchStart = (p) => {
    startPayloads.set('host', p);
    hostSim = createNetSimFromMatchStart(p, fallbackMapId, {
      isGuest: false,
      enableAI: opts.hostEnableAI ?? false,
      players: opts.players,
    });
  };
  for (const g of mesh.guests) {
    g.net.onMatchStart = (p) => {
      startPayloads.set(g.peerId, p);
      guestSims.set(
        g.peerId,
        createNetSimFromMatchStart(p, fallbackMapId, { isGuest: true, enableAI: false, players: opts.players })
      );
    };
    g.net.onSnapshot = (snap) => {
      guestSims.get(g.peerId)?.applyNetSnapshot(snap as Parameters<Simulation['applyNetSnapshot']>[0], 0);
    };
  }
  mesh.hostNet.launchMatch();
  assert.ok(hostSim, 'multi-peer host sim initialized');
  return { hostSim, guestSims, startPayloads };
}

export function wireAndLaunchTwoPeerMatch(
  mesh: ModeP2PMesh,
  fallbackMapId: string,
  opts: { players?: number } = {}
): { hostSim: Simulation; guestSim: Simulation; hostMatchStart: NetMatchStartPayload } {
  let hostSim: Simulation | null = null;
  let guestSim: Simulation | null = null;
  let hostMatchStart: NetMatchStartPayload | null = null;
  mesh.hostNet.onMatchStart = (p) => {
    hostMatchStart = p;
    hostSim = createNetSimFromMatchStart(p, fallbackMapId, { isGuest: false, players: opts.players });
  };
  mesh.guestNet.onMatchStart = (p) => {
    guestSim = createNetSimFromMatchStart(p, fallbackMapId, { isGuest: true, players: opts.players });
  };
  mesh.guestNet.onSnapshot = (snap) => {
    guestSim?.applyNetSnapshot(snap as Parameters<Simulation['applyNetSnapshot']>[0], 0);
  };
  mesh.hostNet.launchMatch();
  assert.ok(hostSim && guestSim && hostMatchStart, 'two-peer match launched cleanly');
  return { hostSim, guestSim, hostMatchStart };
}

export function makeFakeRoomNetPair(roomCode: string): {
  hostNet: NetSession;
  guestNet: NetSession;
  getGuestLobbyState: () => LobbyState | null;
  getHostMatchStart: () => NetMatchStartPayload | null;
  getGuestMatchStart: () => NetMatchStartPayload | null;
} {
  const peers = new Map<string, FakeSyncRoom>();
  let guestLobbyState: LobbyState | null = null;
  let hostMatchStart: NetMatchStartPayload | null = null;
  let guestMatchStart: NetMatchStartPayload | null = null;
  const hostNet = new NetSession({
    room: new FakeSyncRoom(peers, 'host-1', roomCode).asNetRoom(),
    onMatchStart: (p) => {
      hostMatchStart = p;
    },
  });
  const guestNet = new NetSession({
    room: new FakeSyncRoom(peers, 'guest-1', roomCode).asNetRoom(),
    onLobbyState: (st) => {
      guestLobbyState = st;
    },
    onMatchStart: (p) => {
      guestMatchStart = p;
    },
  });
  return {
    hostNet,
    guestNet,
    getGuestLobbyState: () => guestLobbyState,
    getHostMatchStart: () => hostMatchStart,
    getGuestMatchStart: () => guestMatchStart,
  };
}

export function makeGuestOnlineWebMcp(
  sim: Simulation,
  opts: { localTeam?: number; lastSnapshotAt?: number; rttMs?: number; now?: number } = {}
): ReturnType<typeof makeWebMcpCaller> {
  const mcp = makeWebMcpCaller({
    getSim: () => sim,
    getLocalTeam: () => opts.localTeam ?? 1,
    isOnline: () => true,
    getSessionInfo: () => ({
      role: 'guest',
      lastSnapshotAt: opts.lastSnapshotAt ?? 1000,
      rttMs: opts.rttMs ?? 15,
    }),
    now: () => opts.now ?? (opts.lastSnapshotAt ?? 1000) + 50,
  });
  mcp.bridge.syncMatchState({ inMatch: true, modalOpen: false });
  return mcp;
}

export function makeFogToggleWebMcp(sim: Simulation): {
  bridge: ReturnType<typeof makeWebMcpCaller>['bridge'];
  call: ReturnType<typeof makeWebMcpCaller>['call'];
  state: { localTeam: number; ignoreFog: boolean; observing: boolean };
} {
  const state = { localTeam: 0, ignoreFog: false, observing: false };
  const { bridge, call } = makeWebMcpCaller({
    getSim: () => sim,
    getLocalTeam: () => state.localTeam,
    isObserving: () => state.observing,
    ignoreFog: () => state.ignoreFog,
  });
  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  return { bridge, call, state };
}

export async function assertEndedWebMcpStatus(
  bridge: ReturnType<typeof makeWebMcpCaller>['bridge'],
  call: ReturnType<typeof makeWebMcpCaller>['call'],
  expectedGameMode: GameModeId,
  expectedResult: 'victory' | 'defeat'
): Promise<Record<string, unknown>> {
  bridge.syncMatchState({ phase: 'ended', modalOpen: true });
  const endedStatus = await call('get_match_status');
  assert.equal(endedStatus.gameOver, true);
  assert.equal(endedStatus.gameMode, expectedGameMode);
  assert.equal(endedStatus.localResult, expectedResult);
  return endedStatus;
}

export function assertLegacySkirmishRestore(targetSim: Simulation, modeFields: string[], seed = 303): void {
  const skirmSim = new Simulation(asSimMap(generateMap('rustbasin', seed)), { enableAI: false, seed });
  const skirmSaved = deepClone(skirmSim.serializeState()) as Record<string, unknown>;
  delete skirmSaved.gameMode;
  for (const field of modeFields) delete skirmSaved[field];
  assert.equal(targetSim.restoreState(skirmSaved as Parameters<Simulation['restoreState']>[0]), true);
  assert.equal(targetSim.gameMode, 'skirmish');
  for (const field of modeFields) {
    assert.equal((targetSim as unknown as Record<string, unknown>)[field], null);
  }
}

export function buildTwoTeamSuperweapons(sim: Simulation): { sw0: SimBuildingState; sw1: SimBuildingState } {
  for (let t = 0; t < 2; t++) {
    for (let i = 0; i < 4; i++) placeBuildingNearTeam(sim, t, 'power', { free: true, instant: true });
    placeBuildingNearTeam(sim, t, 'tech', { free: true, instant: true });
  }
  const sw0 = placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
  const sw1 = placeBuildingNearTeam(sim, 1, 'superweapon', { free: true, instant: true });
  assert.ok(sw0 && sw1);
  return { sw0, sw1 };
}

export function startModeReplayRecording(
  sim: Simulation,
  opts: {
    mapId: string;
    seed: number;
    matchConfig: Record<string, unknown>;
    checkpointInterval: number;
  }
): {
  recorder: ReplayManager;
  tracker: ReplayEventTracker;
  recordTick: (tick: number) => void;
} {
  const recorder = new ReplayManager();
  const tracker = new ReplayEventTracker();
  recorder.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    mapId: opts.mapId,
    seed: opts.seed,
    dayNightEnabled: false,
    weatherEnabled: false,
    matchConfig: opts.matchConfig,
    teams: buildReplayHeaderTeams(sim),
  } as Parameters<ReplayManager['startRecording']>[0]);
  recorder.recordCheckpoint(0, checkpointHash(sim));
  return {
    recorder,
    tracker,
    recordTick: makeReplayTickRecorder(sim, recorder, tracker, opts.checkpointInterval),
  };
}

export function makeReplayTickRecorder(
  sim: Simulation,
  recorder: ReplayManager,
  tracker: ReplayEventTracker,
  checkpointInterval: number
): (tick: number) => void {
  return (tick: number): void => {
    for (const ev of tracker.collect(sim)) {
      recorder.recordEvent(ev);
    }
    recorder.advanceTick(tick);
    if (tick > 0 && tick % checkpointInterval === 0) {
      recorder.recordCheckpoint(tick, checkpointHash(sim));
    }
  };
}

export function syncGuestFullAndDelta(
  host: Simulation,
  guest: Simulation,
  advanceHost: () => void,
  deltaApplyTimeMs = 0
): { fullSnap: ReturnType<Simulation['packNetSnapshot']>; deltaSnap: ReturnType<Simulation['packNetSnapshot']> } {
  const fullSnap = deepClone(host.packNetSnapshot(0));
  (fullSnap as unknown as Record<string, unknown>).netSeq = 1;
  assert.equal(guest.applyNetSnapshot(fullSnap, 0), true);
  advanceHost();
  const deltaSnap = deepClone(host.packNetSnapshot(0, fullSnap));
  (deltaSnap as unknown as Record<string, unknown>).netSeq = 2;
  const rebuilt = reconstructFullNetSnapshot(fullSnap, deltaSnap);
  assert.equal(guest.applyNetSnapshot(rebuilt, deltaApplyTimeMs), true);
  return { fullSnap, deltaSnap };
}

export interface CueTrackerCollector {
  holo: HoloCommsController;
  assertCaptionsMuted: (subtitleEl: FakeElement) => void;
  events: {
    toasts: Array<[string, string, string?, number?, Record<string, unknown>?]>;
    holo: Array<Record<string, unknown>>;
    announcements: unknown[][];
    pings: unknown[][];
    alerts: unknown[][];
    promotes: unknown[][];
    sfx: unknown[][];
    music: unknown[][];
  };
  hooks: {
    onToast: (...args: unknown[]) => void;
    onHoloComms: (opts: Record<string, unknown>) => void;
    onAnnouncement: (...args: unknown[]) => void;
    onRadarPing: (...args: unknown[]) => void;
    onAlert: (...args: unknown[]) => void;
    onPromote: (...args: unknown[]) => void;
    onExpansionSfx: (...args: unknown[]) => void;
    onCombatMusic: (...args: unknown[]) => void;
  };
}

export function createCueTrackerCollector(holoRoot: FakeElement): CueTrackerCollector {
  const holo = new HoloCommsController({
    rootEl: holoRoot as unknown as HTMLElement,
    externalRenderLoop: true,
  });
  holo.setCaptionsEnabled(false);
  const events: CueTrackerCollector['events'] = {
    toasts: [],
    holo: [],
    announcements: [],
    pings: [],
    alerts: [],
    promotes: [],
    sfx: [],
    music: [],
  };
  const hooks: CueTrackerCollector['hooks'] = {
    onToast: (...args: unknown[]) =>
      events.toasts.push(args as [string, string, string?, number?, Record<string, unknown>?]),
    onHoloComms: (opts: Record<string, unknown>) => {
      events.holo.push(opts);
      holo.showTransmission(opts as Parameters<HoloCommsController['showTransmission']>[0]);
    },
    onAnnouncement: (...args: unknown[]) => events.announcements.push(args),
    onRadarPing: (...args: unknown[]) => events.pings.push(args),
    onAlert: (...args: unknown[]) => events.alerts.push(args),
    onPromote: (...args: unknown[]) => events.promotes.push(args),
    onExpansionSfx: (...args: unknown[]) => events.sfx.push(args),
    onCombatMusic: (...args: unknown[]) => events.music.push(args),
  };
  return {
    holo,
    assertCaptionsMuted(subtitleEl: FakeElement) {
      assert.equal(holo.getState().active, true);
      assert.equal(subtitleEl.textContent, '');
      assert.equal(holo.getCaptionHistory().length, 0);
    },
    events,
    hooks,
  };
}
