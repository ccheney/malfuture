/**
 * Neutral Strategic Context & FoW-Pure Big-Picture Intel (`src/net/webmcp/strategicContext.ts`).
 *
 * Supplies stateless WebMCP clients and Decision API models with the exact big-picture
 * awareness a human reads from the HUD, minimap, and short-term memory:
 *  - Self-chosen strategic plan scratchpad (`activePlan` with live resource progress)
 *  - Rolling decision & combat/alert history (`recentDecisions`, `recentEvents`)
 *  - Factual faction profile & next-tier tech-tree unlocks (`factionProfile`, `techProgression`)
 *  - Strictly FoW-pure map exploration % & public/scouted rival standings (`intel`)
 *  - Per-group live status (position, HP %, idle vs active, unit mix)
 *
 * Zero simulation mutation, zero FoW leakage, zero prescriptive strategy bias.
 */

import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import { BUILDINGS, FACTIONS, RESEARCH, UNITS } from '../../game/config.js';
import type { WebMcpSimLike } from '../webmcp.js';
import { resolveFogForTeam } from './placementHelpers.js';

export interface StrategicPlanState {
  focus: string;
  setAtSec: number;
  setAtTick: number;
}

export interface DecisionHistoryEntry {
  timeSec: number;
  tool: string;
  summary: string;
  ok: boolean;
}

export interface ExplorationSummary {
  exploredPct: number;
  unexploredSectors: string[];
  sectorExploredPct: Record<string, number>;
}

export interface RivalStandingEntry {
  team: number;
  name: string;
  faction: string;
  diplomacy: string;
  socketedCores: number;
  wonderStage: number;
  visibleUnits: number;
  visibleBuildings: number;
  lastSeenPos: { x: number; z: number } | null;
}

export interface RichUnitGroupSummary {
  count: number;
  avgHpPct: number;
  pos: { x: number; z: number };
  idleCount: number;
  inCombatCount: number;
  unitTypes: Record<string, number>;
}

export interface VictoryCountdownEntry {
  kind: 'wonder_ascendance' | 'relic_ascendance' | 'sacred_resonators' | 'orbital_relief';
  team: number;
  teamName: string;
  alliance: number | null;
  relation: 'own' | 'ally' | 'enemy';
  timeLeftSec: number;
  durationSec: number;
  buildingId?: number | null;
  totalCores?: number;
  targetPos: { x: number; z: number } | null;
  targetPositions?: Array<{ buildingId: number | null; x: number; z: number; count?: number }>;
  summary: string;
}

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/**
 * Lightweight 16×16 FoW grid sample computing overall exploration % and per-sector %
 * strictly from the local team's own Fog of War.
 */
export function computeExplorationSummary(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number
): ExplorationSummary | null {
  if (!sim) return null;
  const fog = resolveFogForTeam(sim, localTeam);
  if (!fog || (typeof fog.isExplored !== 'function' && typeof fog.isVisible !== 'function')) return null;

  const mapTiles = sim.map?.size || sim.map?.width || MAP_SIZE;
  const grid = 16;
  const step = Math.max(1, Math.floor(mapTiles / grid));
  let total = 0;
  let explored = 0;
  const sectorTot: Record<string, number> = { nw: 0, ne: 0, sw: 0, se: 0, center: 0 };
  const sectorExp: Record<string, number> = { nw: 0, ne: 0, sw: 0, se: 0, center: 0 };

  const half = mapTiles * 0.5;
  const centerLo = mapTiles * 0.3;
  const centerHi = mapTiles * 0.7;

  for (let gz = 0; gz < grid; gz++) {
    const tz = Math.min(mapTiles - 1, Math.floor((gz + 0.5) * step));
    for (let gx = 0; gx < grid; gx++) {
      const tx = Math.min(mapTiles - 1, Math.floor((gx + 0.5) * step));
      const isExp =
        typeof fog.isExplored === 'function' ? Boolean(fog.isExplored(tx, tz)) : Boolean(fog.isVisible?.(tx, tz));
      total++;
      if (isExp) explored++;

      const isCenter = tx >= centerLo && tx <= centerHi && tz >= centerLo && tz <= centerHi;
      const sector = isCenter ? 'center' : `${tz < half ? 'n' : 's'}${tx < half ? 'w' : 'e'}`;
      sectorTot[sector]++;
      if (isExp) sectorExp[sector]++;
    }
  }

  const sectorExploredPct: Record<string, number> = {};
  const unexploredSectors: string[] = [];
  for (const key of ['center', 'nw', 'ne', 'sw', 'se']) {
    const pct = sectorTot[key] > 0 ? Math.round((sectorExp[key] / sectorTot[key]) * 100) : 0;
    sectorExploredPct[key] = pct;
    if (pct < 35) unexploredSectors.push(key);
  }

  return {
    exploredPct: total > 0 ? Math.round((explored / total) * 100) : 0,
    unexploredSectors,
    sectorExploredPct,
  };
}

/**
 * Public HUD standings (alive vs eliminated, global Cores/Wonder alerts, diplomacy stance)
 * combined with strictly FoW-filtered visible/ghost enemy counts.
 */
export function buildRivalStandings(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number,
  snapshot: Record<string, unknown>
): {
  playersAlive: number;
  totalPlayers: number;
  eliminatedTeams: number[];
  rivals: RivalStandingEntry[];
} | null {
  if (!sim || !Array.isArray(sim.teams) || sim.teams.length === 0) return null;

  const visibleEnemies = (snapshot.visibleEnemies || {}) as {
    units?: Array<Record<string, unknown>>;
    buildings?: Array<Record<string, unknown>>;
  };
  const visUnits = Array.isArray(visibleEnemies.units) ? visibleEnemies.units : [];
  const visBlds = Array.isArray(visibleEnemies.buildings) ? visibleEnemies.buildings : [];
  const ghosts = (Array.isArray(snapshot.enemyGhosts) ? snapshot.enemyGhosts : []) as Array<Record<string, unknown>>;
  const strat = sim.strategy as {
    getDiplomacy?: (a: number, b: number) => string;
  } | null;

  // Global public victory threats (exposed/visible socketed Singularity Cores & Stage-3 / visible Wonders)
  const coreCounts = new Map<number, number>();
  const rawRelics = (sim.relics as { relics?: Array<Record<string, unknown>> } | null | undefined)?.relics;
  if (Array.isArray(rawRelics)) {
    for (const r of rawRelics) {
      if (!r || r.socketBuildingId == null) continue;
      const owner = typeof r.socketTeam === 'number' ? r.socketTeam : -1;
      if (owner < 0) continue;
      const isGlobal = Boolean(r.exposed) || owner === localTeam;
      if (isGlobal) coreCounts.set(owner, (coreCounts.get(owner) || 0) + 1);
    }
  }

  const wonderStages = new Map<number, number>();
  const wv = (sim.strategy as { wonderVictory?: { active?: boolean; team?: number } } | null)?.wonderVictory;
  if (wv?.active && typeof wv.team === 'number' && wv.team >= 0) {
    wonderStages.set(wv.team, 3);
  }
  for (const b of visBlds) {
    if (!b || b.type !== 'wonder') continue;
    const owner = Number(b.team);
    if (!Number.isFinite(owner) || owner < 0) continue;
    const stg = Number(b.wonderStage ?? 1);
    wonderStages.set(owner, Math.max(wonderStages.get(owner) || 0, stg));
  }

  let playersAlive = 0;
  const eliminatedTeams: number[] = [];
  const rivals: RivalStandingEntry[] = [];

  for (const t of sim.teams) {
    if (!t || typeof t.id !== 'number') continue;
    const defeated = Boolean((t as { defeated?: boolean }).defeated);
    if (defeated) {
      eliminatedTeams.push(t.id);
      continue;
    }
    playersAlive++;
    if (t.id === localTeam) continue;

    const tUnits = visUnits.filter((u) => Number(u.team) === t.id);
    const tBlds = visBlds.filter((b) => Number(b.team) === t.id);
    const tGhost = ghosts.find((g) => Number(g.team) === t.id);
    const samplePos = tBlds[0] || tUnits[0] || tGhost || null;

    const diplomacy =
      typeof strat?.getDiplomacy === 'function'
        ? strat.getDiplomacy(localTeam, t.id)
        : typeof sim.isEnemyTeam === 'function' && !sim.isEnemyTeam(localTeam, t.id)
          ? 'ally'
          : 'war';

    rivals.push({
      team: t.id,
      name: String((t as { name?: string }).name || `Team ${t.id + 1}`),
      faction: String((t as { faction?: string }).faction || 'unknown'),
      diplomacy,
      socketedCores: coreCounts.get(t.id) || 0,
      wonderStage: wonderStages.get(t.id) || 0,
      visibleUnits: tUnits.length,
      visibleBuildings: tBlds.length,
      lastSeenPos: samplePos
        ? { x: Math.round(Number(samplePos.x) || 0), z: Math.round(Number(samplePos.z) || 0) }
        : null,
    });
  }

  return {
    playersAlive,
    totalPlayers: sim.teams.length,
    eliminatedTeams,
    rivals,
  };
}

/**
 * Factual faction profile directly from `FACTIONS` (tagline + non-default multipliers).
 */
export function buildFactionProfile(factionId: unknown): Record<string, unknown> | null {
  const id = String(factionId || '').toLowerCase();
  const f = FACTIONS[id];
  if (!f) return null;
  const traits: Record<string, unknown> = {
    id: f.id,
    name: f.name,
    tagline: f.tagline,
  };
  if (f.hpMult && f.hpMult !== 1) traits.hpMult = f.hpMult;
  if (f.damageMult && f.damageMult !== 1) traits.damageMult = f.damageMult;
  if (f.speedMult && f.speedMult !== 1) traits.speedMult = f.speedMult;
  if (f.costMult && f.costMult !== 1) traits.costMult = f.costMult;
  if (f.buildSpeedMult && f.buildSpeedMult !== 1) traits.buildSpeedMult = f.buildSpeedMult;
  if (f.harvestMult && f.harvestMult !== 1) traits.harvestMult = f.harvestMult;
  if (f.vitrixImmune) traits.vitrixImmune = true;
  if (f.vitrixRegen) traits.vitrixRegen = f.vitrixRegen;
  return traits;
}

/**
 * Factual tech-tree preview: shows locked structures, locked units, and upcoming research items
 * along with exact prerequisites and full descriptions.
 */
export function buildTechProgression(techOptions: Record<string, unknown>): Record<string, unknown> | null {
  const allBuildings = (Array.isArray(techOptions.buildings) ? techOptions.buildings : []) as Array<
    Record<string, unknown>
  >;
  const allUnits = (Array.isArray(techOptions.units) ? techOptions.units : []) as Array<Record<string, unknown>>;
  const allResearch = (Array.isArray(techOptions.research) ? techOptions.research : []) as Array<
    Record<string, unknown>
  >;

  const lockedStructures: Array<{
    id: string;
    name: string;
    needs: string[];
    cost: number;
    alloyCost: number;
    desc: string;
  }> = [];
  for (const b of allBuildings) {
    const id = String(b.id || '');
    if (b.prereqsMet) continue;
    const def = BUILDINGS[id];
    const prereqs = Array.isArray(b.missingPrereqs)
      ? (b.missingPrereqs as string[])
      : Array.isArray(def?.prereq)
        ? def.prereq
        : [];
    lockedStructures.push({
      id,
      name: String(b.name || def?.name || id),
      needs: prereqs,
      cost: Number(b.cost ?? def?.cost ?? 0),
      alloyCost: Number(b.alloyCost ?? def?.alloyCost ?? 0),
      desc: String(b.desc || def?.desc || def?.name || id),
    });
  }

  const lockedUnits: Array<{
    id: string;
    name: string;
    needs: string[];
    cost: number;
    alloyCost: number;
    stats: string;
    desc: string;
  }> = [];
  for (const u of allUnits) {
    const id = String(u.id || '');
    if (u.prereqsMet) continue;
    const def = UNITS[id];
    const prereqs = Array.isArray(u.missingPrereqs)
      ? (u.missingPrereqs as string[])
      : Array.isArray(def?.prereq)
        ? def.prereq
        : [];
    lockedUnits.push({
      id,
      name: String(u.name || def?.name || id),
      needs: prereqs,
      cost: Number(u.cost ?? def?.cost ?? 0),
      alloyCost: Number(u.alloyCost ?? def?.alloyCost ?? 0),
      stats: formatUnitCombatProfile(id),
      desc: String(u.desc || def?.desc || def?.name || id),
    });
  }

  const upcomingResearch: Array<{
    id: string;
    name: string;
    cost: number;
    alloyCost: number;
    prereqsMet: boolean;
    desc: string;
  }> = [];
  for (const r of allResearch) {
    if (r.completed) continue;
    const id = String(r.id || '');
    const def = RESEARCH[id];
    upcomingResearch.push({
      id,
      name: String(r.name || def?.name || id),
      cost: Number(r.cost ?? def?.cost ?? 0),
      alloyCost: Number(r.alloyCost ?? def?.alloyCost ?? 0),
      prereqsMet: Boolean(r.prereqsMet),
      desc: String(r.desc || def?.desc || def?.name || id),
    });
  }

  if (lockedStructures.length === 0 && lockedUnits.length === 0 && upcomingResearch.length === 0) return null;
  return {
    ...(lockedStructures.length > 0 ? { lockedStructures } : {}),
    ...(lockedUnits.length > 0 ? { lockedUnits } : {}),
    ...(upcomingResearch.length > 0 ? { upcomingResearch } : {}),
  };
}

/**
 * Computes rich live status (position, avg HP %, idle count, in-combat count, unit mix)
 * for every active named unit group so models can micro multiple fronts.
 */
export function buildRichUnitGroupStatus(
  ownUnits: ReadonlyArray<Record<string, unknown>>,
  unitGroups: Record<string, number[]>,
  enemyUnits: ReadonlyArray<Record<string, unknown>>
): Record<string, RichUnitGroupSummary> | null {
  const names = Object.keys(unitGroups);
  if (names.length === 0) return null;

  const byId = new Map<number, Record<string, unknown>>();
  for (const u of ownUnits) {
    byId.set(Number(u.id), u);
  }

  const out: Record<string, RichUnitGroupSummary> = {};
  for (const name of names) {
    const ids = unitGroups[name] || [];
    if (ids.length === 0) continue;
    let sumX = 0;
    let sumZ = 0;
    let hpPctSum = 0;
    let idleCount = 0;
    let inCombatCount = 0;
    let count = 0;
    const unitTypes: Record<string, number> = {};

    for (const id of ids) {
      const u = byId.get(id);
      if (!u) continue;
      count++;
      const ux = Number(u.x) || 0;
      const uz = Number(u.z) || 0;
      sumX += ux;
      sumZ += uz;
      const maxHp = Math.max(1, Number(u.maxHp) || 100);
      hpPctSum += Math.min(1, Math.max(0, (Number(u.hp) || 0) / maxHp));
      if (u.isIdle) idleCount++;
      const nearEnemy = enemyUnits.some(
        (e) => Math.hypot((Number(e.x) || 0) - ux, (Number(e.z) || 0) - uz) < 12 * TILE_SIZE
      );
      if (nearEnemy || u.state === 'attack' || u.state === 'fighting') inCombatCount++;
      const ut = String(u.type || 'unit');
      unitTypes[ut] = (unitTypes[ut] || 0) + 1;
    }

    if (count > 0) {
      out[name] = {
        count,
        avgHpPct: Math.round((hpPctSum / count) * 100),
        pos: { x: Math.round(sumX / count), z: Math.round(sumZ / count) },
        idleCount,
        inCombatCount,
        unitTypes,
      };
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Factual compact combat stat & counter summary directly from `UNITS[unitId]`.
 */
export function formatUnitCombatProfile(unitId: string): string {
  const def = UNITS[unitId];
  if (!def) return '';
  const parts: string[] = [`${def.hp} HP`];
  const w = def.weapon;
  if (w) {
    const dmg = w.salvoCount && w.salvoCount > 1 ? `${w.damage}x${w.salvoCount} dmg` : `${w.damage} dmg`;
    parts.push(dmg);
    if (w.range >= 14) parts.push(`rng ${w.range}`);
    if (w.splash && w.splash >= 0.8) parts.push(`splash ${w.splash}`);
    if (w.bonusVsDroid && w.bonusVsDroid > 1) parts.push(`+${Math.round((w.bonusVsDroid - 1) * 100)}% vs droids`);
    if (w.bonusVsVehicle && w.bonusVsVehicle > 1) parts.push(`+${Math.round((w.bonusVsVehicle - 1) * 100)}% vs armor`);
    if (w.bonusVsBuilding && w.bonusVsBuilding > 1)
      parts.push(`+${Math.round((w.bonusVsBuilding - 1) * 100)}% vs bldgs`);
    if (w.bonusVsAir && w.bonusVsAir > 1) parts.push(`+${Math.round((w.bonusVsAir - 1) * 100)}% vs air`);
    if (w.empDuration) parts.push('EMP stun');
  }
  if (def.flying) parts.push('flying');
  if (def.commandAuraRadius)
    parts.push(
      `unarmed fleet command, radius ${def.commandAuraRadius}, +30% damage, -25% ordinary damage taken, +20% heavy repair drone speed, no stacking`
    );
  if (unitId === 'logistics') parts.push('unarmed, three armored drones repair allied units and drones with Alloy');
  return parts.join(', ');
}

/**
 * Factual compact combat/power profile for defensive & special structures from `BUILDINGS[buildingId]`.
 */
export function formatBuildingCombatProfile(buildingId: string): string {
  const def = BUILDINGS[buildingId] as
    | (typeof BUILDINGS)[string]
    | (Record<string, unknown> & {
        hp?: number;
        power?: number;
        shieldHp?: number;
        weapon?: {
          damage?: number;
          salvoCount?: number;
          range?: number;
          splash?: number;
          empDuration?: number;
          antiAir?: boolean;
          bonusVsAir?: number;
          bonusVsVehicle?: number;
        };
      })
    | undefined;
  if (!def) return '';
  const w = (def as { weapon?: Record<string, unknown> }).weapon;
  const shieldHp = Number((def as { shieldHp?: number }).shieldHp || 0);
  if (!w && shieldHp <= 0 && buildingId !== 'superweapon' && buildingId !== 'repairbay') return '';
  const parts: string[] = [`${def.hp} HP`];
  if (shieldHp > 0) parts.push(`${shieldHp} shield`);
  if (w) {
    const salvo = Number(w.salvoCount || 1);
    const dmgVal = Number(w.damage || 0);
    if (dmgVal > 0) parts.push(salvo > 1 ? `${dmgVal}x${salvo} dmg` : `${dmgVal} dmg`);
    if (Number(w.range || 0) > 0) parts.push(`rng ${w.range}`);
    if (Number(w.splash || 0) >= 0.8) parts.push(`splash ${w.splash}`);
    if (Number(w.bonusVsAir || 0) > 1) parts.push(`+${Math.round((Number(w.bonusVsAir) - 1) * 100)}% vs air`);
    if (Number(w.bonusVsVehicle || 0) > 1) parts.push(`+${Math.round((Number(w.bonusVsVehicle) - 1) * 100)}% vs armor`);
    if (w.empDuration) parts.push('EMP stun');
  }
  if (typeof def.power === 'number' && def.power < 0) parts.push(`${def.power} pwr`);
  return parts.join(', ');
}

/**
 * Formats the model's self-chosen strategic plan along with live factual progress
 * toward any `save_for:<target>` building, Yard tier, or combat unit milestone.
 */
export function formatActivePlan(
  plan: StrategicPlanState | null | undefined,
  params: {
    timeSec: number;
    credits: number;
    alloy: number;
    techOptions: Record<string, unknown>;
    yardUpgrade: { nextTier?: number | null; cost?: number; alloyCost?: number } | null;
  }
): Record<string, unknown> {
  if (!plan || !plan.focus || plan.focus === 'none') {
    return { focus: 'none' };
  }
  const heldSec = Math.max(0, Math.round(params.timeSec - (plan.setAtSec || 0)));
  const out: Record<string, unknown> = {
    focus: plan.focus,
    heldSec,
  };

  if (plan.focus.startsWith('save_for:')) {
    const targetId = plan.focus.slice('save_for:'.length);
    let cost = 0;
    let alloyCost = 0;
    if (targetId.startsWith('yard_T') && params.yardUpgrade) {
      cost = Number(params.yardUpgrade.cost || 0);
      alloyCost = Number(params.yardUpgrade.alloyCost || 0);
    } else {
      const bList = (Array.isArray(params.techOptions.buildings) ? params.techOptions.buildings : []) as Array<
        Record<string, unknown>
      >;
      const uList = (Array.isArray(params.techOptions.units) ? params.techOptions.units : []) as Array<
        Record<string, unknown>
      >;
      const bMatch = bList.find((b) => String(b.id) === targetId);
      const uMatch = uList.find((u) => String(u.id) === targetId);
      const bDef = BUILDINGS[targetId];
      const uDef = UNITS[targetId];
      cost = Number(bMatch?.cost ?? uMatch?.cost ?? bDef?.cost ?? uDef?.cost ?? 0);
      alloyCost = Number(bMatch?.alloyCost ?? uMatch?.alloyCost ?? bDef?.alloyCost ?? uDef?.alloyCost ?? 0);
    }
    if (cost > 0) {
      out.creditsProgress = `${params.credits}/${cost}`;
      if (alloyCost > 0) out.alloyProgress = `${params.alloy}/${alloyCost}`;
      out.affordableNow = params.credits >= cost && params.alloy >= alloyCost;
    }
  }

  return out;
}

/**
 * Compact digest of recent factual HUD alerts & losses from the tactical snapshot.
 */
export function buildRecentEventsDigest(snapshot: Record<string, unknown>): string[] {
  const events: string[] = [];
  const alerts = Array.isArray(snapshot.alerts) ? snapshot.alerts : [];
  for (let i = Math.max(0, alerts.length - 5); i < alerts.length; i++) {
    const a = alerts[i] as Record<string, unknown> | string;
    const text = typeof a === 'string' ? a : String(a?.text || a?.message || a?.kind || '');
    if (text) events.push(text.slice(0, 90));
  }
  const losses = Array.isArray(snapshot.recentLosses) ? snapshot.recentLosses : [];
  for (let i = Math.max(0, losses.length - 4); i < losses.length; i++) {
    const l = losses[i] as Record<string, unknown>;
    if (!l) continue;
    const kind = String(l.type || l.kind || 'unit');
    const pos = typeof l.x === 'number' && typeof l.z === 'number' ? ` at (${round1(l.x)}, ${round1(l.z)})` : '';
    events.push(`Lost ${kind}${pos}`);
  }
  return events.slice(-8);
}

function resolveCountdownRelation(
  sim: WebMcpSimLike,
  localTeam: number,
  holderTeam: number,
  holderAlliance: number | null
): 'own' | 'ally' | 'enemy' {
  if (holderTeam === localTeam) return 'own';
  if (holderTeam >= 0 && typeof sim.isAllyTeam === 'function' && sim.isAllyTeam(localTeam, holderTeam)) return 'ally';
  const localAll = sim.teams?.[localTeam]?.allianceTeam;
  if (holderAlliance !== null && typeof localAll === 'number' && localAll === holderAlliance) return 'ally';
  return 'enemy';
}

function resolveTeamLabel(sim: WebMcpSimLike, team: number): string {
  const t = team >= 0 ? (sim.teams?.[team] as { name?: string } | undefined) : undefined;
  return t?.name ? String(t.name) : team >= 0 ? `Team ${team + 1}` : 'Unknown';
}

/**
 * Collects ALL active globally broadcast timer-based victory countdowns
 * (Wonder Ascendance, Singularity Core Ascendance, Sacred Resonators, Orbital Relief)
 * with strictly HUD/minimap-parity coordinates and neutral consequence descriptions.
 */
export function buildVictoryCountdowns(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number,
  snapshot?: Record<string, unknown> | null
): VictoryCountdownEntry[] {
  if (!sim || sim.gameOver) return [];
  const out: VictoryCountdownEntry[] = [];

  // 1. Wonder Ascendance (Stage-3 Wonder global ping & countdown)
  const wv = (
    sim.strategy as {
      wonderVictory?: {
        active?: boolean;
        team?: number;
        alliance?: number;
        buildingId?: number | null;
        timeLeft?: number;
        duration?: number;
      };
    } | null
  )?.wonderVictory;
  if (wv?.active && Number(wv.timeLeft ?? 0) > 0) {
    const team = Number(wv.team ?? -1);
    const alliance = typeof wv.alliance === 'number' ? wv.alliance : null;
    const relation = resolveCountdownRelation(sim, localTeam, team, alliance);
    const teamName = resolveTeamLabel(sim, team);
    const timeLeftSec = round1(Number(wv.timeLeft ?? 0));
    const durationSec = round1(Number(wv.duration ?? 240));
    const buildingId = typeof wv.buildingId === 'number' ? wv.buildingId : null;
    // Stage-3 Wonder coordinates are globally broadcast via pushAlertPing on activation.
    const wonderBld = (sim.buildings || []).find(
      (b) => b && b.hp > 0 && (buildingId !== null ? b.id === buildingId : b.type === 'wonder' && b.team === team)
    );
    const targetPos = wonderBld ? { x: round1(wonderBld.x), z: round1(wonderBld.z) } : null;
    const posStr = targetPos ? ` at (${targetPos.x}, ${targetPos.z})` : '';
    const summary =
      relation === 'enemy'
        ? `${teamName} (Team ${team}) wins via Wonder Ascendance in ${timeLeftSec}s unless Stage-3 Wonder${buildingId !== null ? ` #${buildingId}` : ''}${posStr} is destroyed.`
        : `Your alliance wins via Wonder Ascendance in ${timeLeftSec}s if Wonder${buildingId !== null ? ` #${buildingId}` : ''}${posStr} survives.`;
    out.push({
      kind: 'wonder_ascendance',
      team,
      teamName,
      alliance,
      relation,
      timeLeftSec,
      durationSec,
      buildingId,
      targetPos,
      summary,
    });
  }

  // 2. Singularity Core / Relic Ascendance (all cores socketed by one alliance)
  const asc = (
    sim.relics as {
      ascendance?: {
        active?: boolean;
        team?: number;
        alliance?: number;
        timeLeft?: number;
        duration?: number;
        totalCores?: number;
      };
      relics?: Array<{
        socketBuildingId?: number | null;
        socketTeam?: number;
        x?: number;
        z?: number;
        exposed?: boolean;
      }>;
    } | null
  )?.ascendance;
  if (asc?.active && Number(asc.timeLeft ?? 0) > 0) {
    const team = Number(asc.team ?? -1);
    const alliance = typeof asc.alliance === 'number' ? asc.alliance : null;
    const relation = resolveCountdownRelation(sim, localTeam, team, alliance);
    const teamName = resolveTeamLabel(sim, team);
    const timeLeftSec = round1(Number(asc.timeLeft ?? 0));
    const durationSec = round1(Number(asc.duration ?? 300));
    const totalCores = Number(asc.totalCores ?? 3);

    const byVault = new Map<string, { buildingId: number | null; x: number; z: number; count: number }>();
    const snapVaults =
      (snapshot?.objectives as { socketedVaults?: Array<Record<string, unknown>> } | undefined)?.socketedVaults || [];
    for (const v of snapVaults) {
      if (!v || typeof v.x !== 'number' || typeof v.z !== 'number') continue;
      const bId = typeof v.buildingId === 'number' ? v.buildingId : null;
      const key = bId !== null ? String(bId) : `${round1(v.x)},${round1(v.z)}`;
      byVault.set(key, { buildingId: bId, x: round1(v.x), z: round1(v.z), count: Number(v.coreCount ?? 1) });
    }
    if (byVault.size === 0) {
      const rawRelics = (sim.relics as { relics?: Array<Record<string, unknown>> } | null)?.relics || [];
      for (const r of rawRelics) {
        if (!r || r.socketBuildingId == null) continue;
        const rTeam = Number(r.socketTeam ?? -1);
        if (!r.exposed && rTeam !== localTeam) continue;
        const bId = Number(r.socketBuildingId);
        const bld = (sim.buildings || []).find((b) => b && b.id === bId && b.hp > 0);
        const rx = typeof bld?.x === 'number' ? bld.x : Number(r.x ?? 0);
        const rz = typeof bld?.z === 'number' ? bld.z : Number(r.z ?? 0);
        const key = String(bId);
        const cur = byVault.get(key);
        if (cur) cur.count++;
        else byVault.set(key, { buildingId: bId, x: round1(rx), z: round1(rz), count: 1 });
      }
    }
    const targetPositions = Array.from(byVault.values()).sort((a, b) => b.count - a.count);
    const targetPos = targetPositions[0] ? { x: targetPositions[0].x, z: targetPositions[0].z } : null;
    const posStr = targetPos ? ` (primary vault at (${targetPos.x}, ${targetPos.z}))` : '';
    const summary =
      relation === 'enemy'
        ? `${teamName} (Team ${team}) holds all ${totalCores} Singularity Cores and wins via Core Ascendance in ${timeLeftSec}s unless a socketed Yard/Tech Lab is destroyed${posStr}.`
        : `Your alliance holds all ${totalCores} Singularity Cores and wins via Core Ascendance in ${timeLeftSec}s if your socketed vaults survive${posStr}.`;
    out.push({
      kind: 'relic_ascendance',
      team,
      teamName,
      alliance,
      relation,
      timeLeftSec,
      durationSec,
      totalCores,
      targetPos,
      ...(targetPositions.length > 0 ? { targetPositions } : {}),
      summary,
    });
  }

  // 3. Sacred Resonator Hold Victory (all 3 Sacred Resonators held by one alliance)
  const wm = sim.worldMechanics as {
    sacredVictory?: { active?: boolean; team?: number; alliance?: number; timeLeft?: number; duration?: number };
    sacredSites?: Array<{ id?: number; owner?: number; x?: number; z?: number }>;
  } | null;
  const sv = wm?.sacredVictory;
  if (sv?.active && Number(sv.timeLeft ?? 0) > 0) {
    const team = Number(sv.team ?? -1);
    const alliance = typeof sv.alliance === 'number' ? sv.alliance : null;
    const relation = resolveCountdownRelation(sim, localTeam, team, alliance);
    const teamName = resolveTeamLabel(sim, team);
    const timeLeftSec = round1(Number(sv.timeLeft ?? 0));
    const durationSec = round1(Number(sv.duration ?? 360));
    const sites = Array.isArray(wm?.sacredSites) ? wm.sacredSites : [];
    const targetPositions = sites
      .filter((s) => s && typeof s.x === 'number' && typeof s.z === 'number')
      .map((s) => ({ buildingId: null, x: round1(s.x!), z: round1(s.z!) }));
    const targetPos = targetPositions[0] ? { x: targetPositions[0].x, z: targetPositions[0].z } : null;
    const posStr = targetPos ? ` (nearest at (${targetPos.x}, ${targetPos.z}))` : '';
    const summary =
      relation === 'enemy'
        ? `${teamName} (Team ${team}) holds all Sacred Resonators and wins in ${timeLeftSec}s unless any Resonator is neutralized/captured${posStr}.`
        : `Your alliance holds all Sacred Resonators and wins in ${timeLeftSec}s if all sites stay held.`;
    out.push({
      kind: 'sacred_resonators',
      team,
      teamName,
      alliance,
      relation,
      timeLeftSec,
      durationSec,
      targetPos,
      ...(targetPositions.length > 0 ? { targetPositions } : {}),
      summary,
    });
  }

  // 4. Monolith Siege Orbital Relief Clock (Defenders win at 0:00)
  const ms = sim.monolithSiege as {
    active?: boolean;
    clockRemainingSec?: number;
    siegeDurationSec?: number;
    defenderTeams?: number[];
    citadelCenter?: { x?: number; z?: number } | null;
    getState?: () => {
      active?: boolean;
      clockRemainingSec?: number;
      siegeDurationSec?: number;
      defenderTeams?: number[];
      citadelCenter?: { x?: number; z?: number } | null;
    };
  } | null;
  if (sim.gameMode === 'monolith_siege' && ms) {
    const msState = typeof ms.getState === 'function' ? ms.getState() : ms;
    const rem = Number(msState?.clockRemainingSec ?? 0);
    if (msState?.active !== false && rem > 0) {
      const defTeam =
        Array.isArray(msState?.defenderTeams) && msState.defenderTeams.length > 0 ? msState.defenderTeams[0] : 0;
      const alliance = sim.teams?.[defTeam]?.allianceTeam ?? null;
      const relation = resolveCountdownRelation(sim, localTeam, defTeam, alliance);
      const teamName = resolveTeamLabel(sim, defTeam);
      const timeLeftSec = round1(rem);
      const durationSec = round1(Number(msState?.siegeDurationSec ?? rem));
      const cc = msState?.citadelCenter;
      const targetPos =
        cc && typeof cc.x === 'number' && typeof cc.z === 'number' ? { x: round1(cc.x), z: round1(cc.z) } : null;
      const summary =
        relation === 'enemy'
          ? `Defenders win via Orbital Relief in ${timeLeftSec}s unless the Citadel${targetPos ? ` at (${targetPos.x}, ${targetPos.z})` : ''} falls first.`
          : `Orbital Relief arrives in ${timeLeftSec}s — hold the Citadel to win.`;
      out.push({
        kind: 'orbital_relief',
        team: defTeam,
        teamName,
        alliance,
        relation,
        timeLeftSec,
        durationSec,
        targetPos,
        summary,
      });
    }
  }

  out.sort((a, b) => a.timeLeftSec - b.timeLeftSec);
  return out;
}

export interface CalldownAbilityState {
  unlocked: boolean;
  ready: boolean;
  cooldownSec: number;
}

export interface CalldownsStatus {
  dropBunker?: CalldownAbilityState;
  skyDrop?: CalldownAbilityState;
}

/**
 * Mirrors `expansionHud.ts` calldown availability for Tier-2 Relic Drop-Bunker
 * and Sky-Drop Pad orbital reinforcements.
 */
export function buildCalldownsStatus(sim: WebMcpSimLike | null | undefined, localTeam: number): CalldownsStatus | null {
  if (!sim || localTeam < 0) return null;
  const ts = sim.teams?.[localTeam] as Record<string, unknown> | undefined;
  if (!ts) return null;

  const relicSys = sim.relics as {
    getTeamBonuses?: (t: number) => {
      coreCount?: number;
      dropBunkerUnlocked?: boolean;
      apex?: boolean;
      dropBunkerCooldown?: number;
    };
    canUseDropBunker?: (t: number) => boolean;
    getDropBunkerCooldown?: (t: number) => number;
  } | null;
  const bonuses = typeof relicSys?.getTeamBonuses === 'function' ? relicSys.getTeamBonuses(localTeam) : null;
  const coreCount = Number(bonuses?.coreCount ?? 0);
  const isIronbloom = String(ts.faction || '').toLowerCase() === 'ironbloom';
  const bunkerUnlocked = Boolean(
    isIronbloom &&
    (bonuses?.dropBunkerUnlocked || bonuses?.apex || coreCount >= 2 || relicSys?.canUseDropBunker?.(localTeam))
  );
  const bunkerCd = Math.max(
    0,
    Number(bonuses?.dropBunkerCooldown ?? relicSys?.getDropBunkerCooldown?.(localTeam) ?? ts.dropBunkerCooldown ?? 0)
  );

  const worldSys = sim.worldMechanics as {
    techLandmarks?: Array<{ type?: string; owner?: number }>;
    hasTechLandmark?: (t: number, kind: string) => boolean;
    skyDropCooldowns?: Record<number, number>;
    getSkyDropCooldown?: (t: number) => number;
  } | null;
  const hasSkyPad = Boolean(
    (worldSys?.techLandmarks || []).some((l) => l && l.type === 'skydrop_pad' && l.owner === localTeam) ||
    worldSys?.hasTechLandmark?.(localTeam, 'skydrop_pad') ||
    ts.hasSkyDropPad
  );
  const skyCd = Math.max(
    0,
    Number(
      worldSys?.getSkyDropCooldown?.(localTeam) ?? worldSys?.skyDropCooldowns?.[localTeam] ?? ts.skyDropCooldown ?? 0
    )
  );

  if (!bunkerUnlocked && !hasSkyPad) return null;
  return {
    ...(bunkerUnlocked
      ? { dropBunker: { unlocked: true, ready: bunkerCd <= 0.05, cooldownSec: round1(bunkerCd) } }
      : {}),
    ...(hasSkyPad ? { skyDrop: { unlocked: true, ready: skyCd <= 0.05, cooldownSec: round1(skyCd) } } : {}),
  };
}

export interface PublicBountyEntry {
  targetTeam: number;
  targetName: string;
  amount: number;
}

/**
 * Returns all active public bounties (`sim.strategy.bounties`) sorted highest first.
 */
export function buildPublicBounties(sim: WebMcpSimLike | null | undefined): PublicBountyEntry[] {
  const raw = (sim?.strategy as { bounties?: Record<string, { total?: number } | number> } | null)?.bounties;
  if (!raw || !sim) return [];
  const out: PublicBountyEntry[] = [];
  for (const [key, val] of Object.entries(raw)) {
    const targetTeam = Number(key);
    const amount = Math.round(typeof val === 'number' ? val : Number(val?.total ?? 0));
    if (!Number.isFinite(targetTeam) || amount <= 0) continue;
    if (sim.teams?.[targetTeam]?.defeated) continue;
    out.push({ targetTeam, targetName: resolveTeamLabel(sim, targetTeam), amount });
  }
  out.sort((a, b) => b.amount - a.amount);
  return out;
}

export interface IncomingStrikeEntry {
  id: number | string;
  team: number;
  teamName: string;
  relation: 'own' | 'ally' | 'enemy';
  x: number;
  z: number;
  remainingSec: number;
  radius: number;
}

/**
 * Returns globally broadcast or FoW-visible incoming superweapon strikes (e.g. Doomsday Catalyst launch).
 */
export function buildIncomingStrikes(sim: WebMcpSimLike | null | undefined, localTeam: number): IncomingStrikeEntry[] {
  const dd = sim?.doomsday as {
    getState?: (t: number) => {
      globalTelemetry?: boolean;
      pendingStrikes?: Array<Record<string, unknown>>;
    };
    pendingStrikes?: Array<Record<string, unknown>>;
  } | null;
  if (!sim || !dd) return [];
  const state = typeof dd.getState === 'function' ? dd.getState(localTeam) : null;
  const list = Array.isArray(state?.pendingStrikes)
    ? state.pendingStrikes
    : Array.isArray(dd.pendingStrikes)
      ? dd.pendingStrikes
      : [];
  const fog = resolveFogForTeam(sim, localTeam);
  const globalTel = state?.globalTelemetry !== false;
  const out: IncomingStrikeEntry[] = [];
  for (const s of list) {
    if (!s) continue;
    const sx = Number(s.x);
    const sz = Number(s.z);
    if (!Number.isFinite(sx) || !Number.isFinite(sz)) continue;
    const rem = Number(s.remaining ?? s.remainingSec ?? s.eta ?? 0);
    if (rem <= 0) continue;
    const team = Number(s.team ?? -1);
    const relation = resolveCountdownRelation(sim, localTeam, team, sim.teams?.[team]?.allianceTeam ?? null);
    if (!globalTel && relation === 'enemy' && fog) {
      const tx = Math.floor(sx / TILE_SIZE);
      const tz = Math.floor(sz / TILE_SIZE);
      if (typeof fog.isVisible === 'function' && !fog.isVisible(tx, tz)) continue;
    }
    out.push({
      id: (s.id as number | string) ?? out.length,
      team,
      teamName: resolveTeamLabel(sim, team),
      relation,
      x: round1(sx),
      z: round1(sz),
      remainingSec: round1(rem),
      radius: round1(Number(s.radius ?? 8)),
    });
  }
  out.sort((a, b) => a.remainingSec - b.remainingSec);
  return out;
}

/**
 * Classifies a world position into `center | nw | ne | sw | se` using the same bounds as `computeExplorationSummary`.
 */
export function resolveSectorForPos(x: number, z: number, worldSize: number): string {
  const half = worldSize * 0.5;
  const lo = worldSize * 0.3;
  const hi = worldSize * 0.7;
  if (x >= lo && x <= hi && z >= lo && z <= hi) return 'center';
  return `${z < half ? 'n' : 's'}${x < half ? 'w' : 'e'}`;
}

/**
 * Sums remaining Vitrix crystal reserve within `radiusTiles` of a base anchor (strictly from the player's own base vicinity).
 */
export function computeBaseCrystalReserve(
  sim: WebMcpSimLike | null | undefined,
  anchor: { x: number; z: number },
  radiusTiles = 26
): { nearbyCrystalRemaining: number; crystalTileCount: number } | null {
  const crystals = (sim as { crystals?: { amount?: Float32Array | Uint8Array; size?: number } } | null)?.crystals;
  const arr = crystals?.amount;
  if (!arr || arr.length === 0) return null;
  const size = crystals?.size || sim?.map?.size || sim?.map?.width || MAP_SIZE;
  const cx = Math.floor(anchor.x / TILE_SIZE);
  const cz = Math.floor(anchor.z / TILE_SIZE);
  const minX = Math.max(0, cx - radiusTiles);
  const maxX = Math.min(size - 1, cx + radiusTiles);
  const minZ = Math.max(0, cz - radiusTiles);
  const maxZ = Math.min(size - 1, cz + radiusTiles);
  const r2 = radiusTiles * radiusTiles;
  let total = 0;
  let tiles = 0;
  for (let tz = minZ; tz <= maxZ; tz++) {
    const rowOff = tz * size;
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx - cx;
      const dz = tz - cz;
      if (dx * dx + dz * dz > r2) continue;
      const amt = Number(arr[rowOff + tx] || 0);
      if (amt > 0.5) {
        total += amt;
        tiles++;
      }
    }
  }
  return { nearbyCrystalRemaining: Math.round(total), crystalTileCount: tiles };
}

const HIGH_VALUE_POWER_TARGET_WEIGHT: Record<string, number> = {
  wonder: 10,
  superweapon: 8,
  yard: 7,
  tech: 5,
  factory: 4,
  launchpad: 4,
  power: 3,
  geotap: 3,
  refinery: 3,
};

/**
 * Selects the highest-impact target for AoE commander powers (Catalyst Strike / EMP Shockwave):
 * prioritizes active enemy victory-countdown targets, then densest visible cluster of enemy entities/high-value structures.
 */
export function pickBestPowerClusterTarget(
  enemyUnits: ReadonlyArray<Record<string, unknown>>,
  enemyBuildings: ReadonlyArray<Record<string, unknown>>,
  enemyGhosts: ReadonlyArray<Record<string, unknown>>,
  victoryCountdowns: ReadonlyArray<VictoryCountdownEntry>
): { x: number; z: number; reason: string } | null {
  const enemyCountdown = victoryCountdowns.find((c) => c.relation === 'enemy' && c.targetPos);
  if (enemyCountdown?.targetPos) {
    return {
      x: enemyCountdown.targetPos.x,
      z: enemyCountdown.targetPos.z,
      reason: `${enemyCountdown.teamName}'s ${enemyCountdown.kind} (${enemyCountdown.timeLeftSec}s left)`,
    };
  }
  const allTargets: Array<{ x: number; z: number; weight: number; label: string }> = [];
  for (const b of enemyBuildings) {
    const bx = Number(b.x);
    const bz = Number(b.z);
    if (!Number.isFinite(bx) || !Number.isFinite(bz)) continue;
    const type = String(b.type || 'building');
    allTargets.push({ x: bx, z: bz, weight: HIGH_VALUE_POWER_TARGET_WEIGHT[type] ?? 1.5, label: `enemy ${type}` });
  }
  for (const u of enemyUnits) {
    const ux = Number(u.x);
    const uz = Number(u.z);
    if (!Number.isFinite(ux) || !Number.isFinite(uz)) continue;
    const type = String(u.type || 'unit');
    const w = type === 'harvester' || type === 'mcv' ? 2.5 : 1.2;
    allTargets.push({ x: ux, z: uz, weight: w, label: `enemy ${type}` });
  }
  if (allTargets.length > 0) {
    let best = allTargets[0];
    let bestScore = -1;
    let bestNeighbors = 1;
    let bestLabel = allTargets[0].label;
    for (let i = 0; i < allTargets.length; i++) {
      const c = allTargets[i];
      let score = 0;
      let count = 0;
      let topNeighbor = c;
      for (let j = 0; j < allTargets.length; j++) {
        const o = allTargets[j];
        if (Math.hypot(o.x - c.x, o.z - c.z) <= 12) {
          score += o.weight;
          count++;
          if (o.weight > topNeighbor.weight) topNeighbor = o;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
        bestNeighbors = count;
        bestLabel = topNeighbor.label;
      }
    }
    return {
      x: round1(best.x),
      z: round1(best.z),
      reason: bestNeighbors > 1 ? `${bestLabel} cluster (${bestNeighbors} targets)` : bestLabel,
    };
  }
  if (enemyGhosts.length > 0) {
    const g = enemyGhosts[0];
    return { x: round1(Number(g.x)), z: round1(Number(g.z)), reason: 'last-seen enemy position' };
  }
  return null;
}
