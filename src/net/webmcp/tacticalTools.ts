/**
 * `get_tactical_snapshot` and `trade_alloy` (#167, #298, #301): one read for the whole tactical
 * picture (including Singularity Cores, Alloy Salvage Relays, and optional `compact` mode), plus
 * the black-market Alloy exchange the HUD already offers.
 *
 * Zero-cheat: the snapshot is built only from `buildVisibleSnapshot` (the same fog filters as the
 * separate tools), the bridge's alert and damage lookups, and the local team's own economy and stats.
 * Only type imports come from `../webmcp.js`, so there is no runtime import cycle.
 */

import type {
  DoomsdayWebMcpSummary,
  GauntletWebMcpSummary,
  MonolithSiegeWebMcpSummary,
  NomadicWebMcpSummary,
  VisibleBuildingSummary,
  VisibleSnapshot,
  VisibleUnitSummary,
  WaveSurvivalWebMcpSummary,
  WebMcpSimLike,
  WebMcpToolDefinitionLike,
  WebMcpCommandStatus,
  WebMcpSessionStatus,
} from '../webmcp.js';
import { isOptimisticQueueEntry } from '../../game/sim/netSnapshotApply.js';
import { LAUNCHPAD_CONFIG, UNITS } from '../../game/config.js';
import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import {
  buildCalldownsStatus,
  buildIncomingStrikes,
  buildPublicBounties,
  buildVictoryCountdowns,
} from './strategicContext.js';
import {
  getRememberedBridge,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedGeoVent,
  getRememberedTransformer,
} from '../../game/fogMemory.js';
import { buildThreatSummary, type EnemyGhostEntry, type RecentLossSummary } from './deltaTracker.js';

/** Caps that keep one snapshot small; `truncated` says when a list was cut. */
export const TACTICAL_SNAPSHOT_CAPS = Object.freeze({
  ownUnits: 60,
  ownBuildings: 40,
  enemyUnits: 40,
  enemyBuildings: 20,
});

export interface WebMcpCommandOutcome {
  ok: boolean;
  error?: string;
  remote?: boolean;
  status?: WebMcpCommandStatus;
  commandId?: number;
  requestId?: string;
  reason?: string;
  have?: number;
  need?: number;
}

export interface WebMcpCommandRunnerContext {
  wrapTool: <TInput extends Record<string, unknown>>(
    def: Omit<WebMcpToolDefinitionLike, 'execute'>,
    handler: (input: TInput) => unknown | Promise<unknown>
  ) => WebMcpToolDefinitionLike;
  requireActiveSim: () => { sim: WebMcpSimLike; localTeam: number };
  runCommand: (
    cmd: string,
    payload: Record<string, unknown>,
    summary: string,
    opts?: { requestId?: string }
  ) => Promise<WebMcpCommandOutcome>;
}

export interface TacticalToolContext extends WebMcpCommandRunnerContext {
  buildSnapshot: (sim: WebMcpSimLike, localTeam: number) => VisibleSnapshot | null;
  collectAlerts: (
    sim: WebMcpSimLike,
    localTeam: number
  ) => Array<{
    type: string;
    text: string;
    x: number;
    z: number;
    source: 'alert' | 'ping';
  }>;
  computeUnderAttack: (
    sim: WebMcpSimLike,
    localTeam: number
  ) => {
    active: boolean;
    windowSec?: number;
    unitCount?: number;
    buildingCount?: number;
    units?: Array<Record<string, unknown>>;
    buildings?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  sessionStatus: (sim: WebMcpSimLike) => WebMcpSessionStatus;
  getUnifiedPhase?: () => string;
  getCanCommand?: (sim: WebMcpSimLike) => boolean;
  getWinnerDetails?: (sim: WebMcpSimLike) => Record<string, unknown> | null;
  getDelta?: (opts: { sinceTick?: number; sinceEventSeq?: number; limit?: number }) => Record<string, unknown>;
  getRecentLosses?: (sim: WebMcpSimLike, localTeam: number, sinceTick?: number) => RecentLossSummary[];
  getEnemyGhosts?: (sim: WebMcpSimLike, localTeam: number) => EnemyGhostEntry[];
  isPaused: () => boolean;
  getWaveSurvival?: (sim: WebMcpSimLike, localTeam: number) => WaveSurvivalWebMcpSummary | null;
  getDoomsday?: (sim: WebMcpSimLike, localTeam: number) => DoomsdayWebMcpSummary | null;
  getNomadic?: (sim: WebMcpSimLike, localTeam: number) => NomadicWebMcpSummary | null;
  getMonolithSiege?: (sim: WebMcpSimLike, localTeam: number) => MonolithSiegeWebMcpSummary | null;
  getGauntlet?: (sim: WebMcpSimLike, localTeam: number) => GauntletWebMcpSummary | null;
}

/** Black-market price in credits per 100 Alloy (the guest copy can lag the host by one snapshot). */
export function readMarketPrice(sim: WebMcpSimLike): number | null {
  const price = Number((sim.strategy as { marketPrice?: unknown } | null | undefined)?.marketPrice);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function capList<T>(list: T[], cap: number): { items: T[]; total: number; truncated: boolean } {
  return { items: list.slice(0, cap), total: list.length, truncated: list.length > cap };
}

function compactOwnUnit(u: VisibleUnitSummary): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: u.id,
    type: u.type,
    role: u.role,
    x: u.x,
    z: u.z,
    hp: u.hp,
    maxHp: u.maxHp,
    state: u.state,
    movementState: u.movementState,
  };
  if (u.isIdle) out.isIdle = true;
  if (u.airlift) out.airlift = u.airlift;
  if (u.destination) out.destination = u.destination;
  if (u.acquiring) out.acquiring = true;
  if (u.engagedTargetId != null) out.engagedTargetId = u.engagedTargetId;
  if (u.nearestVisibleEnemy) out.nearestVisibleEnemy = u.nearestVisibleEnemy;
  if (u.vetRank > 0) out.vetRank = u.vetRank;
  if (u.cargo > 0 || u.type === 'harvester' || u.type === 'salvager') {
    out.cargo = u.cargo;
    out.cargoCapacity = u.cargoCapacity;
  }
  if (u.hasRelicId !== null) out.hasRelicId = u.hasRelicId;
  return out;
}

function compactOwnBuilding(b: VisibleBuildingSummary): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: b.id,
    type: b.type,
    tx: b.tx,
    tz: b.tz,
    x: b.x,
    z: b.z,
    hp: b.hp,
    maxHp: b.maxHp,
  };
  if (b.constructing) {
    out.constructing = true;
    out.buildProgress = b.buildProgress;
  }
  if (b.poweredOff) out.poweredOff = true;
  if (b.repairing) out.repairing = true;
  if (b.queueLength && b.queueLength > 0) {
    out.queueLength = b.queueLength;
    out.trainProgress = b.trainProgress ?? 0;
  }
  if (b.type === 'yard') {
    out.yardTier = b.yardTier;
    if (b.upgradingTier && b.upgradingTier > 0) out.upgradingTier = b.upgradingTier;
  }
  if (b.type === 'launchpad') {
    out.rocketStage = b.rocketStage || 'empty';
    if (typeof b.rocketProgress === 'number' && b.rocketProgress > 0) out.rocketProgress = b.rocketProgress;
  }
  if (b.type === 'wonder' && typeof b.wonderStage === 'number') {
    out.wonderStage = b.wonderStage;
  }
  if (b.lockedDown) out.lockedDown = true;
  if (b.rallyPoint) out.rallyPoint = b.rallyPoint;
  return out;
}

const TURRET_TYPES = new Set(['turret', 'sam', 'aa_turret', 'artillery', 'hive', 'emptower', 'obelisk', 'wallturret']);

function summarizeForceComposition(
  unitList: ReadonlyArray<{ type: string }>,
  buildingList: ReadonlyArray<{ type: string }>
): { infantry: number; armor: number; air: number; specialist: number; economic: number; turrets: number } {
  let infantry = 0;
  let armor = 0;
  let air = 0;
  let specialist = 0;
  let economic = 0;
  for (let i = 0; i < unitList.length; i++) {
    const t = unitList[i].type;
    const def = UNITS[t] as { category?: string; flying?: boolean; air?: boolean } | undefined;
    if (t === 'harvester' || t === 'salvager' || t === 'mcv') economic++;
    else if (def?.flying || def?.air || def?.category === 'air' || t === 'gunship') air++;
    else if (t === 'engineer' || t === 'towrig' || t === 'empwalker' || t === 'leviathan' || t === 'logistics')
      specialist++;
    else if (def?.category === 'vehicle' || t === 'tank' || t === 'siege' || t === 'railgun' || t === 'flamer') armor++;
    else infantry++;
  }
  let turrets = 0;
  for (let i = 0; i < buildingList.length; i++) {
    if (TURRET_TYPES.has(buildingList[i].type)) turrets++;
  }
  return { infantry, armor, air, specialist, economic, turrets };
}

export function groupSocketedVaults(
  relics: VisibleSnapshot['visibleRelics']
): Array<{ buildingId: number; ownerTeam: number | null; x: number; z: number; coreIds: number[]; coreCount: number }> {
  const byBuilding = new Map<
    number,
    { buildingId: number; ownerTeam: number | null; x: number; z: number; coreIds: number[] }
  >();
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (r.state !== 'socketed' || r.socketBuildingId == null) continue;
    let entry = byBuilding.get(r.socketBuildingId);
    if (!entry) {
      entry = {
        buildingId: r.socketBuildingId,
        ownerTeam: r.ownerTeam,
        x: r.x,
        z: r.z,
        coreIds: [],
      };
      byBuilding.set(r.socketBuildingId, entry);
    }
    if (!entry.coreIds.includes(r.id)) entry.coreIds.push(r.id);
  }
  return Array.from(byBuilding.values()).map((v) => ({ ...v, coreCount: v.coreIds.length }));
}

/** Pure: the snapshot body from a visible snapshot plus the bridge lookups (exported for tests). */
export interface SpecialGameModeResolvers {
  getWaveSurvival?: (sim: WebMcpSimLike, team: number) => unknown;
  getDoomsday?: (sim: WebMcpSimLike, team: number) => unknown;
  getNomadic?: (sim: WebMcpSimLike, team: number) => unknown;
  getMonolithSiege?: (sim: WebMcpSimLike, team: number) => unknown;
  getGauntlet?: (sim: WebMcpSimLike, team: number) => unknown;
}

export function resolveSpecialGameModeSummaries(
  sim: WebMcpSimLike,
  localTeam: number,
  resolvers: SpecialGameModeResolvers
): {
  isSpecialMode: boolean;
  fields: Record<string, unknown>;
} {
  const mode = sim.gameMode;
  const isSiege = mode === 'siege_protocol';
  const isDoomsday = mode === 'superweapon_race';
  const isNomadic = mode === 'nomadic_mcv';
  const isMonolith = mode === 'monolith_siege';
  const isGauntlet = mode === 'tactical_gauntlet';
  const waveSurvival =
    isSiege && typeof resolvers.getWaveSurvival === 'function' ? resolvers.getWaveSurvival(sim, localTeam) : null;
  const doomsday =
    isDoomsday && typeof resolvers.getDoomsday === 'function' ? resolvers.getDoomsday(sim, localTeam) : null;
  const nomadic = isNomadic && typeof resolvers.getNomadic === 'function' ? resolvers.getNomadic(sim, localTeam) : null;
  const monolithSiege =
    isMonolith && typeof resolvers.getMonolithSiege === 'function' ? resolvers.getMonolithSiege(sim, localTeam) : null;
  const gauntlet =
    isGauntlet && typeof resolvers.getGauntlet === 'function' ? resolvers.getGauntlet(sim, localTeam) : null;
  return {
    isSpecialMode: isSiege || isDoomsday || isNomadic || isMonolith || isGauntlet,
    fields: {
      ...(waveSurvival ? { waveSurvival } : {}),
      ...(doomsday ? { doomsday } : {}),
      ...(nomadic ? { nomadic } : {}),
      ...(monolithSiege ? { monolithSiege } : {}),
      ...(gauntlet ? { gauntlet } : {}),
    },
  };
}

function isPointExploredForTeam(sim: WebMcpSimLike, localTeam: number, wx: number, wz: number): boolean {
  const fog =
    (typeof sim.getTeamFog === 'function' ? sim.getTeamFog(localTeam) : null) ||
    (Array.isArray(sim.teamFogs) ? sim.teamFogs[localTeam] : null) ||
    sim.fog ||
    null;
  if (!fog) return true;
  if (typeof fog.isWorldExplored === 'function') return Boolean(fog.isWorldExplored(wx, wz));
  if (typeof fog.isExplored === 'function') {
    return Boolean(fog.isExplored(Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE)));
  }
  return true;
}

function buildTacticalMapFeatures(sim: WebMcpSimLike, localTeam: number) {
  const map = sim.map;
  const hz = (sim as { hazards?: Record<string, unknown> }).hazards || {};
  const fog =
    (typeof sim.getTeamFog === 'function' ? sim.getTeamFog(localTeam) : null) ||
    (Array.isArray(sim.teamFogs) ? sim.teamFogs[localTeam] : null) ||
    sim.fog ||
    null;
  const resolveCoords = (rec: Record<string, unknown>) => {
    const x = typeof rec.x === 'number' ? rec.x : typeof rec.tx === 'number' ? (rec.tx + 0.5) * TILE_SIZE : NaN;
    const z = typeof rec.z === 'number' ? rec.z : typeof rec.tz === 'number' ? (rec.tz + 0.5) * TILE_SIZE : NaN;
    return Number.isFinite(x) && Number.isFinite(z) ? { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 } : null;
  };

  const geoRaw = (hz.geoVents ?? map?.geoVents) as Array<Record<string, unknown>> | undefined;
  const untappedGeoVents: Array<{ id: unknown; x: number; z: number }> = [];
  for (const v of Array.isArray(geoRaw) ? geoRaw : []) {
    if (!v) continue;
    const pt = resolveCoords(v);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    const mem = getRememberedGeoVent(
      sim,
      v as Parameters<typeof getRememberedGeoVent>[1],
      localTeam,
      !fog,
      fog ?? undefined
    );
    if (!mem.suppressed) untappedGeoVents.push({ id: v.id ?? untappedGeoVents.length, x: pt.x, z: pt.z });
    if (untappedGeoVents.length >= 8) break;
  }

  const parksRaw = (hz.stealthParks ?? map?.stealthParks) as Array<Record<string, unknown>> | undefined;
  const stealthParks: Array<{ id: unknown; x: number; z: number }> = [];
  for (const p of Array.isArray(parksRaw) ? parksRaw : []) {
    if (!p) continue;
    const pt = resolveCoords(p);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    stealthParks.push({ id: p.id ?? stealthParks.length, x: pt.x, z: pt.z });
    if (stealthParks.length >= 8) break;
  }

  const transRaw = (hz.transformers ?? hz.streetTransformers ?? map?.streetTransformers) as
    | Array<Record<string, unknown>>
    | undefined;
  const activeTransformers: Array<{ id: unknown; x: number; z: number }> = [];
  for (const t of Array.isArray(transRaw) ? transRaw : []) {
    if (!t) continue;
    const pt = resolveCoords(t);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    const mem = getRememberedTransformer(
      sim,
      t as Parameters<typeof getRememberedTransformer>[1],
      localTeam,
      !fog,
      fog ?? undefined
    );
    if (!mem.destroyed) activeTransformers.push({ id: t.id ?? activeTransformers.length, x: pt.x, z: pt.z });
    if (activeTransformers.length >= 8) break;
  }

  const cryoRaw = (hz.cryoLeaks ?? map?.cryoLeaks) as Array<Record<string, unknown>> | undefined;
  const activeCryoLeaks: Array<{ id: unknown; x: number; z: number }> = [];
  for (const c of Array.isArray(cryoRaw) ? cryoRaw : []) {
    if (!c) continue;
    const pt = resolveCoords(c);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    const mem = getRememberedCryoLeak(
      sim,
      c as Parameters<typeof getRememberedCryoLeak>[1],
      localTeam,
      !fog,
      fog ?? undefined
    );
    if (!mem.sealed) activeCryoLeaks.push({ id: c.id ?? activeCryoLeaks.length, x: pt.x, z: pt.z });
    if (activeCryoLeaks.length >= 8) break;
  }

  const wm = (
    sim as {
      worldMechanics?: { bridges?: Array<Record<string, unknown>>; collapsibleChokes?: Array<Record<string, unknown>> };
    }
  ).worldMechanics;
  const bridges: Array<{ id: unknown; targetId: string; state: string; x: number; z: number }> = [];
  for (const br of Array.isArray(wm?.bridges) ? wm.bridges : []) {
    if (!br) continue;
    const pt = resolveCoords(br);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    const mem = getRememberedBridge(
      sim,
      br as Parameters<typeof getRememberedBridge>[1],
      localTeam,
      !fog,
      fog ?? undefined
    );
    bridges.push({
      id: br.id,
      targetId: `bridge:${String(br.id)}`,
      state: String(mem.state || br.state || 'intact'),
      x: pt.x,
      z: pt.z,
    });
    if (bridges.length >= 8) break;
  }

  const chokes: Array<{ id: unknown; targetId: string; state: string; x: number; z: number }> = [];
  for (const ch of Array.isArray(wm?.collapsibleChokes) ? wm.collapsibleChokes : []) {
    if (!ch) continue;
    const pt = resolveCoords(ch);
    if (!pt || !isPointExploredForTeam(sim, localTeam, pt.x, pt.z)) continue;
    const mem = getRememberedChoke(
      sim,
      ch as Parameters<typeof getRememberedChoke>[1],
      localTeam,
      !fog,
      fog ?? undefined
    );
    const state = String(mem.state || ch.state || 'intact');
    if (state !== 'cleared') {
      chokes.push({ id: ch.id, targetId: `choke:${String(ch.id)}`, state, x: pt.x, z: pt.z });
    }
    if (chokes.length >= 8) break;
  }

  if (
    untappedGeoVents.length === 0 &&
    stealthParks.length === 0 &&
    activeTransformers.length === 0 &&
    activeCryoLeaks.length === 0 &&
    bridges.length === 0 &&
    chokes.length === 0
  ) {
    return null;
  }

  return {
    ...(untappedGeoVents.length ? { untappedGeoVents } : {}),
    ...(stealthParks.length ? { stealthParks } : {}),
    ...(activeTransformers.length ? { activeTransformers } : {}),
    ...(activeCryoLeaks.length ? { activeCryoLeaks } : {}),
    ...(bridges.length ? { bridges } : {}),
    ...(chokes.length ? { chokes } : {}),
  };
}

export function buildTacticalSnapshot(
  ctx: TacticalToolContext,
  sim: WebMcpSimLike,
  localTeam: number,
  opts: { compact?: boolean; sinceTick?: number } = {}
) {
  const compact = Boolean(opts.compact);
  const snap = ctx.buildSnapshot(sim, localTeam);
  if (!snap) throw new Error('No active match simulation');
  const ts = sim.teams?.[localTeam];
  const pop = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : { used: 0, queued: 0, cap: 0 };
  const own = snap.ownUnits.filter((u) => u.isOwn);
  const ownBuildings = snap.ownBuildings.filter((b) => b.isOwn);
  // Nearest enemies first: distance to the closest own building (or unit when the base is gone)
  const anchors = ownBuildings.length > 0 ? ownBuildings : own;
  const threatDist = (e: { x: number; z: number }) => {
    let best = Infinity;
    for (const a of anchors) best = Math.min(best, Math.hypot(a.x - e.x, a.z - e.z));
    return Number.isFinite(best) ? best : 0;
  };
  const enemyUnits = [...snap.visibleEnemies.units].sort((a, b) => threatDist(a) - threatDist(b));
  const enemyBuildings = [...snap.visibleEnemies.buildings].sort((a, b) => threatDist(a) - threatDist(b));
  const units = capList(own, TACTICAL_SNAPSHOT_CAPS.ownUnits);
  const buildings = capList(ownBuildings, TACTICAL_SNAPSHOT_CAPS.ownBuildings);
  const eu = capList(enemyUnits, TACTICAL_SNAPSHOT_CAPS.enemyUnits);
  const eb = capList(enemyBuildings, TACTICAL_SNAPSHOT_CAPS.enemyBuildings);
  const allStats = (sim as { stats?: unknown }).stats;
  const stats = ((Array.isArray(allStats) ? allStats[localTeam] : null) || {}) as Record<string, unknown>;
  const n = (v: unknown) => Math.round(Number(v) || 0);
  const r1 = (v: unknown) => Math.round((Number(v) || 0) * 10) / 10;
  // A guest's pending (unconfirmed) entries are not in the host's queue.
  const queueLen = (q: unknown) => (Array.isArray(q) ? q.filter((e) => !isOptimisticQueueEntry(e)).length : 0);

  const specialMode = resolveSpecialGameModeSummaries(sim, localTeam, ctx);

  // Strategic objectives summary (Singularity Cores, Alloy Salvage Relays, scrap, caches, vaults, landmarks).
  // Strictly built from FoW-safe `buildVisibleSnapshot` + own team's relic bonuses + public Ascendance timer.
  const carryingRelicUnitIds = own.filter((u) => u.hasRelicId !== null).map((u) => u.id);
  const relicBonuses =
    localTeam >= 0 && typeof sim.relics?.getTeamBonuses === 'function' ? sim.relics.getTeamBonuses(localTeam) : null;
  const asc = sim.relics?.ascendance as
    | { active?: boolean; team?: number; alliance?: number; timeLeft?: number; totalCores?: number }
    | null
    | undefined;
  const relicStatus = sim.relics
    ? {
        ownSocketed: relicBonuses?.coreCount ?? 0,
        tier: relicBonuses?.tier ?? 0,
        activeEffects: relicBonuses?.activeEffects ?? [],
        ...(asc?.active
          ? {
              ascendance: {
                active: true,
                team: asc.team,
                alliance: asc.alliance,
                timeLeftSec: Math.round(Number(asc.timeLeft) * 10) / 10,
                totalCores: asc.totalCores,
              },
            }
          : {}),
      }
    : null;

  const socketedVaults = groupSocketedVaults(snap.visibleRelics);
  const objectives: Record<string, unknown> = {
    ...(carryingRelicUnitIds.length > 0 ? { carryingRelicUnitIds } : {}),
    ...(relicStatus ? { relicStatus } : {}),
    relics: snap.visibleRelics.slice(0, 12),
    ...(socketedVaults.length > 0 ? { socketedVaults } : {}),
    salvageNodes: snap.visibleObjectives.salvageNodes.slice(0, 16),
    ...(!compact || snap.visibleObjectives.scrapFields.length > 0
      ? { scrapFields: snap.visibleObjectives.scrapFields.slice(0, 12) }
      : {}),
    ...(!compact || snap.visibleCaches.length > 0 ? { caches: snap.visibleCaches.slice(0, 10) } : {}),
    ...(!compact || snap.visibleVaults.length > 0 ? { vaults: snap.visibleVaults.slice(0, 8) } : {}),
    ...(!compact || snap.visibleObjectives.techLandmarks.length > 0
      ? { techLandmarks: snap.visibleObjectives.techLandmarks.slice(0, 12) }
      : {}),
    ...(!compact || snap.visibleObjectives.sacredResonators.length > 0
      ? { sacredResonators: snap.visibleObjectives.sacredResonators.slice(0, 8) }
      : {}),
    ...(!compact || snap.visibleObjectives.garrisons.length > 0
      ? { garrisons: snap.visibleObjectives.garrisons.slice(0, 10) }
      : {}),
  };

  const underAttack = ctx.computeUnderAttack(sim, localTeam);
  const alerts = ctx.collectAlerts(sim, localTeam);
  const recentLosses =
    typeof ctx.getRecentLosses === 'function'
      ? ctx
          .getRecentLosses(sim, localTeam)
          .filter((l) => l.team === localTeam)
          .slice(-10)
      : [];
  const enemyGhosts = typeof ctx.getEnemyGhosts === 'function' ? ctx.getEnemyGhosts(sim, localTeam) : [];
  const threatSummary = buildThreatSummary(ownBuildings, snap.visibleEnemies.units, snap.visibleEnemies.buildings);
  const mapSizeTiles = sim.map?.size || sim.map?.width || MAP_SIZE;
  const ownYard = ownBuildings.find((b) => b.type === 'yard') || ownBuildings[0] || null;
  const mapSummary = {
    sizeTiles: mapSizeTiles,
    sizeWorld: mapSizeTiles * TILE_SIZE,
    tileSizeWorld: TILE_SIZE,
    ownBase: ownYard ? { tx: ownYard.tx, tz: ownYard.tz, x: ownYard.x, z: ownYard.z } : null,
  };
  const winnerDetails = snap.gameOver && typeof ctx.getWinnerDetails === 'function' ? ctx.getWinnerDetails(sim) : null;
  const changesSince =
    typeof opts.sinceTick === 'number' && Number.isFinite(opts.sinceTick) && typeof ctx.getDelta === 'function'
      ? ctx.getDelta({ sinceTick: opts.sinceTick })
      : null;

  const ownLaunchpads = ownBuildings
    .filter((b) => b.type === 'launchpad' && !b.constructing)
    .map((b) => ({
      id: b.id,
      rocketStage: b.rocketStage || 'empty',
      rocketProgress: b.rocketProgress ?? 0,
    }));
  const teamSat = (
    sim.orbitalSats as
      | Array<{ passesRemaining?: number; launchingRockets?: Array<{ satsDeployed?: boolean }> }>
      | undefined
  )?.[localTeam];
  const ridingCount = Array.isArray(teamSat?.launchingRockets)
    ? teamSat.launchingRockets.filter((r) => r && !r.satsDeployed).length
    : 0;
  const passesRemaining = Number(teamSat?.passesRemaining) || 0;
  const orbital =
    ownLaunchpads.length > 0 || passesRemaining > 0
      ? {
          passesRemaining,
          orbitFull:
            passesRemaining + ridingCount * LAUNCHPAD_CONFIG.maxPasses + LAUNCHPAD_CONFIG.maxPasses >
            LAUNCHPAD_CONFIG.maxOrbitPasses,
          launchpads: ownLaunchpads,
        }
      : null;

  const composition = {
    own: summarizeForceComposition(own, ownBuildings),
    visibleEnemies: summarizeForceComposition(enemyUnits, enemyBuildings),
  };
  const tacticalMap = buildTacticalMapFeatures(sim, localTeam);
  const victoryCountdowns = buildVictoryCountdowns(sim, localTeam, { objectives });
  const calldowns = buildCalldownsStatus(sim, localTeam);
  const bounties = buildPublicBounties(sim);
  const incomingStrikes = buildIncomingStrikes(sim, localTeam);

  return {
    ok: true,
    localTeam,
    ...(compact ? { compact: true } : {}),
    ...(victoryCountdowns.length > 0 ? { victoryCountdowns } : {}),
    ...(calldowns ? { calldowns } : {}),
    ...(bounties.length > 0 ? { bounties } : {}),
    ...(incomingStrikes.length > 0 ? { incomingStrikes } : {}),
    match: {
      mapId: snap.mapId,
      ...(specialMode.isSpecialMode ? { gameMode: sim.gameMode } : {}),
      timeSec: snap.time,
      tick: snap.tick,
      paused: Boolean(ctx.isPaused()),
      gameOver: snap.gameOver,
      winner: snap.winner,
      ...(winnerDetails ? { winnerDetails } : {}),
      victoryReason: snap.victoryReason,
      faction: ts?.faction || null,
      ...((sim as { startingCredits?: number }).startingCredits !== undefined
        ? { startingCredits: (sim as { startingCredits?: number }).startingCredits }
        : {}),
      session: ctx.sessionStatus(sim),
    },
    ...specialMode.fields,
    mapSummary,
    threatSummary,
    composition,
    ...(orbital ? { orbital } : {}),
    ...(tacticalMap ? { tacticalMap } : {}),
    economy: {
      credits: Math.floor(ts?.credits ?? 0),
      alloy: Math.floor(ts?.alloy ?? 0),
      alloyIncome: r1(ts?.alloyIncome),
      rawVtx: r1(ts?.rawVtx),
      rawVtxCap: n(ts?.rawVtxCap),
      vtxProcessCap: r1(ts?.vtxProcessCap),
      vtxProcessRate: r1(ts?.vtxProcessRate),
      rawScrap: r1(ts?.rawScrap),
      rawScrapCap: n(ts?.rawScrapCap),
      scrapProcessCap: r1(ts?.scrapProcessCap),
      scrapProcessRate: r1(ts?.scrapProcessRate),
      storageCap: ts?.storageCap ?? 0,
      alloyStorageCap: ts?.alloyStorageCap ?? 0,
      powerProduced: ts?.powerProduced ?? 0,
      powerConsumed: ts?.powerConsumed ?? 0,
      lowPower: Boolean(ts?.lowPower),
      popUsed: pop.used ?? 0,
      popQueued: pop.queued ?? 0,
      popCap: pop.cap ?? 0,
      marketPrice: readMarketPrice(sim),
      readyBuilding: ts?.readyBuilding ?? null,
      queueLengths: {
        building: queueLen(ts?.queues?.building),
        droid: queueLen(ts?.queues?.droid),
        vehicle: queueLen(ts?.queues?.vehicle),
        research: queueLen(ts?.queues?.research),
      },
    },
    objectives,
    underAttack,
    recentLosses,
    alerts,
    ...(changesSince ? { changesSince } : {}),
    // The local team's own counters only (snapshots carry every team's; other teams' stay hidden)
    ownStats: {
      unitsLost: n(stats.unitsLost),
      buildingsLost: n(stats.buildingsLost),
      kills: n(stats.kills),
      unitsBuilt: n(stats.unitsBuilt),
      buildingsBuilt: n(stats.buildingsBuilt),
    },
    ownUnits: compact ? units.items.map(compactOwnUnit) : units.items,
    idleUnitCount: own.filter((u) => u.isIdle).length,
    ownBuildings: compact ? buildings.items.map(compactOwnBuilding) : buildings.items,
    alliedUnitCount: snap.ownUnits.length - own.length,
    visibleEnemies: {
      units: compact
        ? eu.items.map((u) => ({ id: u.id, type: u.type, team: u.team, x: u.x, z: u.z, hp: u.hp, maxHp: u.maxHp }))
        : eu.items,
      buildings: compact
        ? eb.items.map((b) => ({ id: b.id, type: b.type, team: b.team, x: b.x, z: b.z, hp: b.hp, maxHp: b.maxHp }))
        : eb.items,
    },
    ...(enemyGhosts.length > 0 ? { enemyGhosts } : {}),
    counts: {
      ownUnits: units.total,
      ownBuildings: buildings.total,
      enemyUnits: eu.total,
      enemyBuildings: eb.total,
    },
    truncated: units.truncated || buildings.truncated || eu.truncated || eb.truncated,
  };
}

export function buildTacticalTools(ctx: TacticalToolContext): {
  getTacticalSnapshot: WebMcpToolDefinitionLike;
  getTacticalDelta: WebMcpToolDefinitionLike;
  tradeAlloy: WebMcpToolDefinitionLike;
} {
  const getTacticalSnapshot = ctx.wrapTool(
    {
      name: 'get_tactical_snapshot',
      description:
        'One read of the tactical picture: match and connection status, mapSummary, threatSummary, economy, strategic objectives (Singularity Cores + socketedVaults, Alloy Salvage Relays, scrap/caches/vaults/landmarks), own units (with role, movementState, destination, acquireRange, nearestVisibleEnemy) and buildings, visible enemies + enemyGhosts, alerts, underAttack (with attackerIds/recentDamage/direction), recentLosses, and own stats. Pass compact: true to stay well under 10 KB, and optional sinceTick to include compact changesSince.',
      inputSchema: {
        type: 'object',
        properties: {
          compact: {
            type: 'boolean',
            description:
              'Omit static/redundant fields (w, h, isOwn, stance, non-harvester cargoCapacity) for a smaller payload',
          },
          sinceTick: {
            type: 'integer',
            minimum: 0,
            description: 'Optional last-seen sim tick cursor to include a compact changesSince summary',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    (input: { compact?: boolean; sinceTick?: number }) => {
      const { sim, localTeam } = ctx.requireActiveSim();
      return buildTacticalSnapshot(ctx, sim, localTeam, {
        compact: Boolean(input?.compact),
        ...(typeof input?.sinceTick === 'number' ? { sinceTick: input.sinceTick } : {}),
      });
    }
  );

  const getTacticalDelta = ctx.wrapTool(
    {
      name: 'get_tactical_delta',
      description:
        'Compact combat and event delta since sinceTick or sinceEventSeq (much smaller than get_tactical_snapshot). Returns new alerts, underAttack (with attackerIds), recentLosses (units & buildings with killerTeam and tick), structured events (base_under_attack, unit_lost, building_lost, production_complete, research_complete, harvester_idle, low_power, enemy_spotted/enemy_lost_sight), changed own units/buildings, enemy vision diffs, economy/phase/canCommand diffs, and cursorReset/truncated indicators.',
      inputSchema: {
        type: 'object',
        properties: {
          sinceTick: { type: 'integer', minimum: 0, description: 'Last-seen simulation tick cursor' },
          sinceEventSeq: { type: 'integer', minimum: 0, description: 'Last-seen monotonic event sequence number' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max events to return (default 40)' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    (input: { sinceTick?: number; sinceEventSeq?: number; limit?: number }) => {
      ctx.requireActiveSim();
      if (typeof ctx.getDelta !== 'function') {
        return { ok: false, error: 'Delta tracker is unavailable' };
      }
      return ctx.getDelta({
        ...(typeof input?.sinceTick === 'number' ? { sinceTick: input.sinceTick } : {}),
        ...(typeof input?.sinceEventSeq === 'number' ? { sinceEventSeq: input.sinceEventSeq } : {}),
        ...(typeof input?.limit === 'number' ? { limit: input.limit } : {}),
      });
    }
  );

  const tradeAlloy = ctx.wrapTool(
    {
      name: 'trade_alloy',
      description:
        'Trade on the black market. action "buy" spends up to spendCredits Vitrix credits on Alloy; action "sell" sells up to sellAlloy Alloy for credits (less when funds or storage run short). The price (credits per 100 Alloy, marketPrice in get_economy_status) moves with demand and can change between the read and the trade.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['buy', 'sell'] },
          spendCredits: { type: 'integer', minimum: 1, maximum: 100000, description: 'buy: credits to spend' },
          sellAlloy: { type: 'integer', minimum: 1, maximum: 100000, description: 'sell: Alloy to sell' },
          requestId: { type: 'string', description: 'Optional idempotency key that survives retries/reconnects' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { action: 'buy' | 'sell'; spendCredits?: number; sellAlloy?: number; requestId?: string }) => {
      const buy = input.action === 'buy';
      const amount = buy ? input.spendCredits : input.sellAlloy;
      if (amount === undefined) {
        return { ok: false, error: buy ? 'action "buy" needs spendCredits' : 'action "sell" needs sellAlloy' };
      }
      if ((buy ? input.sellAlloy : input.spendCredits) !== undefined) {
        return {
          ok: false,
          error: buy ? 'action "buy" takes spendCredits only' : 'action "sell" takes sellAlloy only',
        };
      }
      const { sim } = ctx.requireActiveSim();
      const priceSeen = readMarketPrice(sim);
      const res = await ctx.runCommand(
        'tradeMarket',
        { action: buy ? 'buy_alloy' : 'sell_alloy', amount },
        buy ? `Buy Alloy for ${amount} credits` : `Sell ${amount} Alloy`,
        input.requestId ? { requestId: input.requestId } : undefined
      );
      if (!res.ok) return res;
      return {
        ok: true,
        remote: Boolean(res.remote),
        status: res.status || (res.remote ? 'sent' : 'applied'),
        ...(res.commandId !== undefined ? { commandId: res.commandId } : {}),
        ...(res.requestId ? { requestId: res.requestId } : {}),
        action: input.action,
        ...(buy ? { spendCredits: amount } : { sellAlloy: amount }),
        marketPriceSeen: priceSeen,
      };
    }
  );

  return { getTacticalSnapshot, getTacticalDelta, tradeAlloy };
}
