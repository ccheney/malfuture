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

/** Caps that keep one snapshot small; `truncated` says when a list was cut. */
export const TACTICAL_SNAPSHOT_CAPS = Object.freeze({
  ownUnits: 60,
  ownBuildings: 40,
  enemyUnits: 40,
  enemyBuildings: 20,
});

interface CommandOutcomeLike {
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

export interface TacticalToolContext {
  wrapTool: <TInput extends Record<string, unknown>>(
    def: Omit<WebMcpToolDefinitionLike, 'execute'>,
    handler: (input: TInput) => unknown | Promise<unknown>
  ) => WebMcpToolDefinitionLike;
  requireActiveSim: () => { sim: WebMcpSimLike; localTeam: number };
  buildSnapshot: (sim: WebMcpSimLike, localTeam: number) => VisibleSnapshot | null;
  collectAlerts: (sim: WebMcpSimLike, localTeam: number) => unknown[];
  computeUnderAttack: (sim: WebMcpSimLike, localTeam: number) => { active: boolean; [key: string]: unknown };
  sessionStatus: (sim: WebMcpSimLike) => WebMcpSessionStatus;
  isPaused: () => boolean;
  getWaveSurvival?: (sim: WebMcpSimLike, localTeam: number) => WaveSurvivalWebMcpSummary | null;
  getDoomsday?: (sim: WebMcpSimLike, localTeam: number) => DoomsdayWebMcpSummary | null;
  getNomadic?: (sim: WebMcpSimLike, localTeam: number) => NomadicWebMcpSummary | null;
  getMonolithSiege?: (sim: WebMcpSimLike, localTeam: number) => MonolithSiegeWebMcpSummary | null;
  getGauntlet?: (sim: WebMcpSimLike, localTeam: number) => GauntletWebMcpSummary | null;
  runCommand: (
    cmd: string,
    payload: Record<string, unknown>,
    summary: string,
    opts?: { requestId?: string }
  ) => Promise<CommandOutcomeLike>;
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
    x: u.x,
    z: u.z,
    hp: u.hp,
    maxHp: u.maxHp,
    state: u.state,
  };
  if (u.isIdle) out.isIdle = true;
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
  if (b.type === 'yard') out.yardTier = b.yardTier;
  if (b.rallyPoint) out.rallyPoint = b.rallyPoint;
  return out;
}

/** Pure: the snapshot body from a visible snapshot plus the bridge lookups (exported for tests). */
export function buildTacticalSnapshot(
  ctx: TacticalToolContext,
  sim: WebMcpSimLike,
  localTeam: number,
  opts: { compact?: boolean } = {}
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
  // A guest's pending (unconfirmed) entries are not in the host's queue.
  const queueLen = (q: unknown) => (Array.isArray(q) ? q.filter((e) => !isOptimisticQueueEntry(e)).length : 0);

  const isSiege = sim.gameMode === 'siege_protocol';
  const isDoomsday = sim.gameMode === 'superweapon_race';
  const isNomadic = sim.gameMode === 'nomadic_mcv';
  const isMonolith = sim.gameMode === 'monolith_siege';
  const isGauntlet = sim.gameMode === 'tactical_gauntlet';
  const waveSurvival =
    isSiege && typeof ctx.getWaveSurvival === 'function' ? ctx.getWaveSurvival(sim, localTeam) : null;
  const doomsday = isDoomsday && typeof ctx.getDoomsday === 'function' ? ctx.getDoomsday(sim, localTeam) : null;
  const nomadic = isNomadic && typeof ctx.getNomadic === 'function' ? ctx.getNomadic(sim, localTeam) : null;
  const monolithSiege =
    isMonolith && typeof ctx.getMonolithSiege === 'function' ? ctx.getMonolithSiege(sim, localTeam) : null;
  const gauntlet = isGauntlet && typeof ctx.getGauntlet === 'function' ? ctx.getGauntlet(sim, localTeam) : null;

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

  const objectives: Record<string, unknown> = {
    ...(carryingRelicUnitIds.length > 0 ? { carryingRelicUnitIds } : {}),
    ...(relicStatus ? { relicStatus } : {}),
    relics: snap.visibleRelics.slice(0, 12),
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
  };

  return {
    ok: true,
    localTeam,
    ...(compact ? { compact: true } : {}),
    match: {
      mapId: snap.mapId,
      ...(isSiege || isDoomsday || isNomadic || isMonolith || isGauntlet ? { gameMode: sim.gameMode } : {}),
      timeSec: snap.time,
      tick: snap.tick,
      paused: Boolean(ctx.isPaused()),
      gameOver: snap.gameOver,
      winner: snap.winner,
      victoryReason: snap.victoryReason,
      faction: ts?.faction || null,
      session: ctx.sessionStatus(sim),
    },
    ...(waveSurvival ? { waveSurvival } : {}),
    ...(doomsday ? { doomsday } : {}),
    ...(nomadic ? { nomadic } : {}),
    ...(monolithSiege ? { monolithSiege } : {}),
    ...(gauntlet ? { gauntlet } : {}),
    economy: {
      credits: Math.floor(ts?.credits ?? 0),
      alloy: Math.floor(ts?.alloy ?? 0),
      alloyIncome: Math.round((ts?.alloyIncome ?? 0) * 10) / 10,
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
    underAttack: ctx.computeUnderAttack(sim, localTeam),
    alerts: ctx.collectAlerts(sim, localTeam),
    // The local team's own counters only (snapshots carry every team's; other teams' stay hidden)
    ownStats: {
      unitsLost: n(stats.unitsLost),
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
  tradeAlloy: WebMcpToolDefinitionLike;
} {
  const getTacticalSnapshot = ctx.wrapTool(
    {
      name: 'get_tactical_snapshot',
      description:
        'One read of the tactical picture: match and connection status, economy (with alloyIncome & marketPrice), strategic objectives (Singularity Cores/relics, carryingRelicUnitIds, Alloy Salvage Relays, scrap fields, caches/vaults, landmarks), own units and buildings, visible enemies (nearest first), alerts, underAttack (with recentDamage/direction/attackType), and own stats. Pass compact: true to omit static/redundant fields and stay well under 10 KB.',
      inputSchema: {
        type: 'object',
        properties: {
          compact: {
            type: 'boolean',
            description:
              'Omit static/redundant fields (w, h, isOwn, stance, non-harvester cargoCapacity) for a smaller payload',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    (input: { compact?: boolean }) => {
      const { sim, localTeam } = ctx.requireActiveSim();
      return buildTacticalSnapshot(ctx, sim, localTeam, { compact: Boolean(input?.compact) });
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

  return { getTacticalSnapshot, tradeAlloy };
}
