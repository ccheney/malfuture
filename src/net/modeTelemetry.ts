/**
 * Pure, read-only, zero-DOM game-mode & entity telemetry helpers shared across
 * `src/net/webmcp.ts` and `src/ui/*` (`hud.ts`, `hudV2.ts`, `expansionHud.ts`, `minimap.ts`, `dialogs.ts`).
 */

import { MAP_SIZE, TILE_SIZE } from '../engine/math.js';
import { normalizeNomadicCrystalAmount } from '../game/crystalSim.js';
import { forEachWorldRadiusTile } from '../game/worldSystemHelpers.js';
import type { GauntletSectorSummary, GauntletState } from '../game/types.js';

type AnyRecord = Record<string, any>;

export function isFriendlyTeamRelation(
  sim: AnyRecord | null | undefined,
  playerTeam: number,
  teamId: number | null | undefined
): boolean {
  if (teamId === playerTeam) return true;
  if (teamId == null || teamId < 0) return false;
  if (typeof sim?.isEnemyTeam === 'function') return !sim.isEnemyTeam(playerTeam, teamId);
  const pAll = sim?.teams?.[playerTeam]?.allianceTeam;
  const oAll = sim?.teams?.[teamId]?.allianceTeam;
  if (pAll !== undefined && oAll !== undefined) return pAll === oAll;
  return false;
}

export function extractEntityWorldPos(obj: AnyRecord | number[] | null | undefined): { wx: number; wz: number } | null {
  if (!obj) return null;
  if (Array.isArray(obj) && obj.length >= 2) return { wx: obj[0], wz: obj[1] };
  const rec = obj as AnyRecord;
  if (rec.wx != null && rec.wz != null) return { wx: rec.wx, wz: rec.wz };
  if (rec.x != null && rec.z != null) return { wx: rec.x, wz: rec.z };
  if (rec.tx != null && rec.tz != null) {
    return { wx: (rec.tx + 0.5) * TILE_SIZE, wz: (rec.tz + 0.5) * TILE_SIZE };
  }
  return null;
}

/**
 * Strict FoW / Intel gate for Siege Protocol wave composition previews (#188).
 */
export function hasSiegeWaveIntelCore(
  sim: AnyRecord | null | undefined,
  playerTeam = 0,
  ignoreFog = false,
  isFriendlyFn?: (sim: AnyRecord, localTeam: number, teamId: number) => boolean
): boolean {
  if (!sim) return false;
  if (ignoreFog || playerTeam < 0) return true;
  const teams = Array.isArray(sim.teams) ? sim.teams : [];
  const checkFriendly = isFriendlyFn || isFriendlyTeamRelation;
  const isFriendlyDefender = (teamId: number): boolean => {
    if (teamId < 0) return false;
    const ts = teams[teamId];
    if (ts && (ts.isWaveDirector || ts.defeated)) return false;
    return checkFriendly(sim, playerTeam, teamId);
  };

  const buildings = Array.isArray(sim.buildings) ? sim.buildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.dead || b.hp <= 0 || b.type !== 'radar') continue;
    if ((b.buildProgress ?? 1.0) < 1.0 || b.poweredOff || b.packing || (b.empTimer || 0) > 1.5) continue;
    const ts = teams[b.team];
    if (ts?.lowPower) continue;
    if (isFriendlyDefender(b.team)) return true;
  }

  const worldSys = sim.worldMechanics || sim.world || null;
  const landmarks = Array.isArray(worldSys?.techLandmarks) ? worldSys.techLandmarks : [];
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (!lm || lm.type !== 'overwatch_spire' || (lm.owner ?? -1) < 0) continue;
    if (isFriendlyDefender(lm.owner)) return true;
  }

  const sats = Array.isArray(sim.orbitalSats) ? sim.orbitalSats : [];
  for (let t = 0; t < sats.length; t++) {
    if (sats[t]?.active && isFriendlyDefender(t)) return true;
  }
  if (sim.orbitalSat?.active) {
    const satTeam = sim.orbitalSat.team ?? playerTeam;
    if (isFriendlyDefender(satTeam)) return true;
  }
  return false;
}

export interface NomadicReserveMetrics {
  vitrixRemaining: number;
  vitrixBaseline: number;
  seepRemaining: number;
  seepBaseline: number;
  scrapRemaining: number;
  scrapBaseline: number;
}

export function computeNomadicReserveMetrics(
  sim: AnyRecord,
  anchorX: number,
  anchorZ: number,
  vitrixRadius: number,
  scrapRadius: number,
  reserveScale: number,
  activeOases: ReadonlyArray<{ x?: number; z?: number; crystalTiles?: number }>
): NomadicReserveMetrics {
  const vitrixRadiusSq = vitrixRadius * vitrixRadius;
  const scrapRadiusSq = scrapRadius * scrapRadius;
  const mapObj = sim.map as AnyRecord | undefined;
  const mapSize = mapObj?.size || MAP_SIZE;
  const csAmt = sim.crystalSim?.amount as ArrayLike<number> | undefined;

  let vitrixRemaining = 0;
  if (csAmt && csAmt.length > 0) {
    forEachWorldRadiusTile(anchorX, anchorZ, vitrixRadius, mapSize, (idx) => {
      vitrixRemaining += Math.max(0, Number(csAmt[idx]) || 0);
    });
  }

  let vitrixBaseline = 0;
  const initialCrystals = (mapObj?.initialCrystals || []) as Array<{
    tx: number;
    tz: number;
    amount: number;
    variant?: number;
  }>;
  for (let i = 0; i < initialCrystals.length; i++) {
    const ic = initialCrystals[i];
    if (!ic || !(ic.amount > 0)) continue;
    const wx = (ic.tx + 0.5) * TILE_SIZE;
    const wz = (ic.tz + 0.5) * TILE_SIZE;
    if ((wx - anchorX) * (wx - anchorX) + (wz - anchorZ) * (wz - anchorZ) > vitrixRadiusSq) continue;
    const baseAmt = normalizeNomadicCrystalAmount(ic.amount, ic.variant ?? 1);
    vitrixBaseline += Math.max(1, Math.round(baseAmt * reserveScale));
  }

  for (let i = 0; i < activeOases.length; i++) {
    const o = activeOases[i];
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
    const ox = o.x as number;
    const oz = o.z as number;
    if ((ox - anchorX) * (ox - anchorX) + (oz - anchorZ) * (oz - anchorZ) <= vitrixRadiusSq) {
      vitrixBaseline += Math.max(0, (o.crystalTiles || 0) * 89);
    }
  }

  let seepRemaining = 0;
  let seepBaseline = 0;
  const seepNodes = (mapObj?.seepNodes || []) as Array<{
    tx: number;
    tz: number;
    reserve?: number;
    maxReserve?: number;
  }>;
  for (let i = 0; i < seepNodes.length; i++) {
    const node = seepNodes[i];
    if (!node) continue;
    const wx = (node.tx + 0.5) * TILE_SIZE;
    const wz = (node.tz + 0.5) * TILE_SIZE;
    if ((wx - anchorX) * (wx - anchorX) + (wz - anchorZ) * (wz - anchorZ) > vitrixRadiusSq) continue;
    const rem = Math.max(0, node.reserve ?? 0);
    const base = Math.max(rem, node.maxReserve ?? 0);
    seepRemaining += rem;
    seepBaseline += base;
  }

  let scrapRemaining = 0;
  let scrapBaseline = 0;
  const scrapFields = (sim.scrapFields || []) as Array<{
    x?: number;
    z?: number;
    amount?: number;
    maxAmount?: number;
  }>;
  for (let i = 0; i < scrapFields.length; i++) {
    const sf = scrapFields[i];
    if (!sf || !Number.isFinite(sf.x) || !Number.isFinite(sf.z)) continue;
    const sx = sf.x as number;
    const sz = sf.z as number;
    if ((sx - anchorX) * (sx - anchorX) + (sz - anchorZ) * (sz - anchorZ) > scrapRadiusSq) continue;
    const rem = Math.max(0, sf.amount || 0);
    const base = Math.max(rem, sf.maxAmount || 0);
    scrapRemaining += rem;
    scrapBaseline += base;
  }

  return {
    vitrixRemaining,
    vitrixBaseline,
    seepRemaining,
    seepBaseline,
    scrapRemaining,
    scrapBaseline,
  };
}

export interface TacticalGauntletRuntimeLike {
  active?: boolean;
  pendingSkydrops?: Array<{ id: number; team: number; x: number; z: number; remainingSec: number }>;
  getState?: () => GauntletState;
  getAllSectors?: () => GauntletSectorSummary[];
}

export function resolveTacticalGauntletContext(
  sim: AnyRecord | null | undefined
): { tg: TacticalGauntletRuntimeLike | null | undefined; tgState: Partial<GauntletState> } | null {
  const tg = sim?.tacticalGauntlet as TacticalGauntletRuntimeLike | null | undefined;
  if (!sim || (sim.gameMode !== 'tactical_gauntlet' && !tg?.active)) {
    return null;
  }
  const tgState: Partial<GauntletState> =
    typeof tg?.getState === 'function' ? tg.getState() : (tg as Partial<GauntletState>) || {};
  return { tg, tgState };
}

export function resolveGauntletPointCoords(pt: { x?: number; z?: number; tx?: number; tz?: number }): {
  x: number;
  z: number;
  hasCoords: boolean;
} {
  const x = Number.isFinite(pt.x) ? Number(pt.x) : Number.isFinite(pt.tx) ? (Number(pt.tx) + 0.5) * TILE_SIZE : NaN;
  const z = Number.isFinite(pt.z) ? Number(pt.z) : Number.isFinite(pt.tz) ? (Number(pt.tz) + 0.5) * TILE_SIZE : NaN;
  return { x, z, hasCoords: Number.isFinite(x) && Number.isFinite(z) };
}

export function tallyGauntletObjectives<T extends { priority: 'primary' | 'secondary'; completed: boolean }>(
  objectives: readonly T[]
): { primaryList: T[]; secondaryList: T[]; primaryCompleted: number; secondaryCompleted: number } {
  const primaryList = objectives.filter((o) => o.priority === 'primary');
  const secondaryList = objectives.filter((o) => o.priority === 'secondary');
  return {
    primaryList,
    secondaryList,
    primaryCompleted: primaryList.filter((o) => o.completed).length,
    secondaryCompleted: secondaryList.filter((o) => o.completed).length,
  };
}

export function isTeamResearchDone(
  sim: AnyRecord | null | undefined,
  playerTeam: number,
  team: AnyRecord | null | undefined,
  id: string
): boolean {
  if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
  const r = team?.research || team?.upgrades || team?.completedResearch;
  if (!r) return false;
  if (r instanceof Set) return r.has(id);
  if (Array.isArray(r)) return r.includes(id);
  return Boolean(r[id]);
}

export function collectSelectedAliveEntities(
  sim: AnyRecord,
  ids: readonly number[],
  reuseSet?: Set<number>
): { idSet: Set<number>; selectedUnits: AnyRecord[]; selectedBuildings: AnyRecord[] } {
  const idSet = reuseSet ?? new Set<number>();
  if (reuseSet) idSet.clear();
  for (let i = 0; i < ids.length; i++) idSet.add(ids[i]);

  const selectedUnits: AnyRecord[] = [];
  const selectedBuildings: AnyRecord[] = [];
  for (const u of sim.units || []) {
    if (u && !u.dead && u.hp > 0 && idSet.has(u.id)) selectedUnits.push(u);
  }
  for (const b of sim.buildings || []) {
    if (b && !b.dead && b.hp > 0 && idSet.has(b.id)) selectedBuildings.push(b);
  }
  return { idSet, selectedUnits, selectedBuildings };
}
