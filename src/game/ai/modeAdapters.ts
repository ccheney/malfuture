/**
 * Cognitive AI 2.0 — Game-Mode Parity Adapters.
 *
 * Pure advisory & command-dispatch adapters for mode-aware AI play:
 *  - `siege_protocol` Co-op AI Defender adapter (portal anchors, composition counters, Holdout Wonder)
 *  - `tactical_gauntlet` Co-op AI Ally adapter (cohesive primary objective push, Sapper blackout/skydrop, Nano-Kit retreat)
 *  - `nomadic_mcv` proactive relocation (70s camp threshold & < 35% reserves + Oasis) and cap-freeing building seller
 *  - `superweapon_race` non-shield faction counter-plan (Ironbloom / Chitin / Rustborn)
 */

import { TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { UNITS } from '../config.js';
import type {
  GauntletCheckpoint,
  GauntletObjective,
  GauntletState,
  SiegeConfig,
  SiegePortalDef,
  WaveCompositionPreviewItem,
  WaveSurvivalSnapshot,
} from '../types.js';
import type {
  AIBuildingState,
  AIPerceptionSnapshot,
  AISimulationLike,
  AIUnitState,
  KnownEnemyBuilding,
  KnownEnemyUnit,
  NomadicPerceptionIntel,
} from './perception.js';
import { resolveTeamHomePos } from './mapTactics.js';

export type SiegePortalLike = Partial<SiegePortalDef> & { id: string };

type WaveSnapLike = Partial<Omit<WaveSurvivalSnapshot, 'phase' | 'threatClass' | 'activePortals'>> & {
  phase?: string;
  threatClass?: string;
  active?: boolean;
  variant?: string;
  nextWaveSec?: number;
  activePortals?: SiegePortalLike[];
};

type GauntletObjectiveLike = Partial<Omit<GauntletObjective, 'priority' | 'kind'>> & {
  priority?: string;
  kind?: string;
};

type GauntletSnapLike = Partial<Omit<GauntletState, 'objectives' | 'checkpoints' | 'pendingSkydrops' | 'outcome'>> & {
  active?: boolean;
  outcome?: string;
  objectives?: Array<GauntletObjectiveLike>;
  checkpoints?: Array<Partial<GauntletCheckpoint>>;
  pendingSkydrops?: unknown[];
};

export interface ModeAdapterPerceptionLike extends Omit<
  Partial<AIPerceptionSnapshot>,
  'waveSurvivalIntel' | 'gauntletIntel'
> {
  waveSurvivalIntel?: WaveSnapLike | null;
  gauntletIntel?: GauntletSnapLike | null;
}

export interface ModeAdapterSimLike extends Omit<
  AISimulationLike,
  'siegeConfig' | 'waveSurvival' | 'tacticalGauntlet'
> {
  siegeConfig?:
    | (Partial<Omit<SiegeConfig, 'variant' | 'difficulty'>> & {
        variant?: string;
        difficulty?: string;
      })
    | null;
  waveSurvival?: {
    active?: boolean;
    getSnapshot?: () => WaveSnapLike;
    getPortals?: () => SiegePortalLike[];
  } | null;
  tacticalGauntlet?: {
    active?: boolean;
    pendingSkydrops?: unknown[];
    getSnapshot?: () => GauntletSnapLike;
    getState?: () => GauntletSnapLike;
    sectors?: Map<string, { id: string; anchorX: number; anchorZ: number }>;
  } | null;
}

export interface SiegeDefenseAnchor {
  portalId: string;
  x: number;
  z: number;
  portalX: number;
  portalZ: number;
}

export interface SiegeProtocolDirective {
  active: boolean;
  wave: number;
  phase: string;
  threatClass: string;
  variant: string;
  activePortals: SiegePortalLike[];
  defenseAnchors: SiegeDefenseAnchor[];
  counterUnitWeights: Record<string, number>;
  counterBuildingWeights: Record<string, number>;
  suppressEnemySpawnScouting: boolean;
  suppressOffensiveWaves: boolean;
  prioritizeWonder: boolean;
  wonderTargetStage: number;
}

export interface GauntletAllyStepResult {
  active: boolean;
  objectiveId: string | null;
  objectiveKind: string | null;
  objectivePos: { x: number; z: number } | null;
  groupedUnitIds: number[];
  sapperOrders: Array<{
    unitId: number;
    action: 'skydrop_pad' | 'blackout' | 'capture' | 'escort';
    targetX: number;
    targetZ: number;
  }>;
  woundedRetreatIds: number[];
  regrouping: boolean;
}

export interface NomadicRelocationAdvice {
  shouldRelocate: boolean;
  reason: 'stagnant_camp_cataclysm' | 'low_reserves_oasis' | 'reserves_depleted' | null;
  urgency: 'none' | 'medium' | 'high' | 'critical';
  oasisTarget?: { x: number; z: number };
}

export interface DoomsdayNonShieldAdjustments {
  isNonShieldFaction: boolean;
  minStructureSpread: number;
  earlyAggressionMult: number;
  preferPowerSnipe: boolean;
}

const NON_SHIELD_FACTIONS = new Set(['ironbloom', 'chitin', 'rustborn']);
const NOMADIC_STAGNANT_RELOCATE_SEC = 70;
const NOMADIC_LOW_RESERVES_FRAC = 0.35;
const NOMADIC_HIGH_PRIORITY_BUILDINGS = new Set(['tech', 'helipad', 'radar', 'factory', 'superweapon', 'wonder']);
const WALL_TYPES = new Set(['wall', 'wallturret', 'wallgate']);

const GAUNTLET_WOUNDED_HP_FRAC = 0.45;
const GAUNTLET_SQUAD_SPLIT_SPREAD = 18.0;

function getWorldSize(sim: ModeAdapterSimLike | null | undefined): number {
  const s = sim?.map?.size;
  return typeof s === 'number' && Number.isFinite(s) && s > 0 ? s * TILE_SIZE : WORLD_SIZE;
}

function addWeight(table: Record<string, number>, key: string, weight: number): void {
  table[key] = Math.max(table[key] ?? 1.0, weight);
}

function computeSiegeCounters(
  threatClass: string,
  preview: ReadonlyArray<WaveCompositionPreviewItem> | null | undefined
): { unitWeights: Record<string, number>; buildingWeights: Record<string, number> } {
  const unitWeights: Record<string, number> = {};
  const buildingWeights: Record<string, number> = {};

  const tc = (threatClass || '').toLowerCase();
  let airCount = 0;
  let empCount = 0;
  let heavySiegeCount = 0;
  let armorCount = 0;
  let swarmCount = 0;

  if (Array.isArray(preview)) {
    for (let i = 0; i < preview.length; i++) {
      const item = preview[i];
      if (!item || item.count <= 0) continue;
      const t = item.unitType;
      if (t === 'gunship' || t === 'swarmer') airCount += item.count;
      else if (t === 'empwalker') empCount += item.count;
      else if (t === 'siege' || t === 'railgun' || t === 'leviathan') heavySiegeCount += item.count;
      else if (t === 'tank' || t === 'flamer') armorCount += item.count;
      else if (t === 'droid' || t === 'skimmer' || t === 'scout' || t === 'purge') swarmCount += item.count;
    }
  }

  const isElectronicAir = tc === 'electronic_air' || tc === 'air_emp' || airCount >= 2 || airCount + empCount >= 3;
  const isHeavySiege = tc === 'heavy_siege' || tc === 'siege' || tc === 'boss' || heavySiegeCount >= 2;
  const isProbesOrArmor =
    tc === 'probes' || tc === 'probe' || tc === 'armor_breach' || tc === 'armor' || armorCount >= 2;
  const isSwarm = tc === 'swarm' || swarmCount >= 5;

  if (isElectronicAir) {
    addWeight(unitWeights, 'rocket', 1.9);
    addWeight(unitWeights, 'empwalker', 1.65);
    addWeight(unitWeights, 'gunship', 1.35);
    addWeight(buildingWeights, 'sam', 2.25);
    addWeight(buildingWeights, 'emptower', 1.85);
  }
  if (isHeavySiege) {
    addWeight(unitWeights, 'railgun', 2.15);
    addWeight(unitWeights, 'gunship', 1.95);
    addWeight(unitWeights, 'siege', 1.8);
    addWeight(buildingWeights, 'obelisk', 1.75);
    addWeight(buildingWeights, 'artillery', 1.65);
    addWeight(buildingWeights, 'repairbay', 1.5);
  }
  if (isProbesOrArmor) {
    addWeight(unitWeights, 'tank', 1.9);
    addWeight(unitWeights, 'rocket', 1.4);
    addWeight(buildingWeights, 'turret', 2.0);
    addWeight(buildingWeights, 'repairbay', 1.85);
    addWeight(buildingWeights, 'wallturret', 1.5);
  }
  if (isSwarm) {
    addWeight(unitWeights, 'flamer', 2.0);
    addWeight(unitWeights, 'tank', 1.45);
    addWeight(buildingWeights, 'turret', 1.95);
    addWeight(buildingWeights, 'artillery', 1.7);
    addWeight(buildingWeights, 'repairbay', 1.55);
  }

  return { unitWeights, buildingWeights };
}

/**
 * Co-op AI Defender adapter for `siege_protocol`:
 * reads `waveSurvival.getSnapshot()`, computes portal-facing defense anchors, builds counter-unit/defense weights,
 * suppresses empty-spawn scouting & offensive waves, and enables Stage-3 Wonder priority in Holdout variants.
 */
export function getSiegeProtocolDirective(
  sim: ModeAdapterSimLike | null | undefined,
  teamId: number,
  perceptionSnap?: ModeAdapterPerceptionLike | null
): SiegeProtocolDirective {
  const isWaveDirector = Boolean(sim?.teams?.[teamId]?.isWaveDirector);
  const waveIntel = perceptionSnap?.waveSurvivalIntel ?? null;
  const isSiegeMode = sim?.gameMode === 'siege_protocol' || Boolean(waveIntel?.active);

  if (!isSiegeMode || isWaveDirector) {
    return {
      active: false,
      wave: 0,
      phase: 'inactive',
      threatClass: 'none',
      variant: 'endless',
      activePortals: [],
      defenseAnchors: [],
      counterUnitWeights: {},
      counterBuildingWeights: {},
      suppressEnemySpawnScouting: false,
      suppressOffensiveWaves: false,
      prioritizeWonder: false,
      wonderTargetStage: 0,
    };
  }

  const waveSnap = waveIntel ?? sim?.waveSurvival?.getSnapshot?.() ?? null;
  const worldSize = getWorldSize(sim);
  const home = resolveTeamHomePos(sim, teamId, perceptionSnap, worldSize);

  const rawPortals: SiegePortalLike[] =
    Array.isArray(waveSnap?.activePortals) && waveSnap.activePortals.length > 0
      ? waveSnap.activePortals
      : (sim?.waveSurvival?.getPortals?.() ?? []);

  const defenseAnchors: SiegeDefenseAnchor[] = [];
  for (let i = 0; i < rawPortals.length; i++) {
    const p = rawPortals[i];
    if (!p) continue;
    const px = typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const pz = typeof p.z === 'number' && Number.isFinite(p.z) ? p.z : ((p.tz ?? 0) + 0.5) * TILE_SIZE;
    const dx = px - home.x;
    const dz = pz - home.z;
    const dist = Math.hypot(dx, dz) || 1;
    const anchorDist = clamp(dist * 0.25, 12, 18);
    defenseAnchors.push({
      portalId: p.id,
      x: clamp(home.x + (dx / dist) * anchorDist, 6, worldSize - 6),
      z: clamp(home.z + (dz / dist) * anchorDist, 6, worldSize - 6),
      portalX: px,
      portalZ: pz,
    });
  }

  const threatClass = String(waveSnap?.threatClass || 'probe');
  const { unitWeights, buildingWeights } = computeSiegeCounters(threatClass, waveSnap?.compositionPreview);

  const variant = String(
    sim?.siegeConfig?.variant ??
      (waveIntel && typeof waveIntel.variant === 'string' ? waveIntel.variant : null) ??
      (waveSnap?.targetWaves === 15 ? 'holdout_15' : waveSnap?.targetWaves === 20 ? 'holdout_20' : 'endless')
  );
  const prioritizeWonder =
    variant === 'holdout_15' ||
    variant === 'holdout_20' ||
    (typeof waveSnap?.targetWaves === 'number' && waveSnap.targetWaves > 0);

  return {
    active: true,
    wave: waveSnap?.wave ?? 0,
    phase: String(waveSnap?.phase ?? 'grace'),
    threatClass,
    variant,
    activePortals: rawPortals.map((p) => ({ ...p })),
    defenseAnchors,
    counterUnitWeights: unitWeights,
    counterBuildingWeights: buildingWeights,
    suppressEnemySpawnScouting: true,
    suppressOffensiveWaves: true,
    prioritizeWonder,
    wonderTargetStage: prioritizeWonder ? 3 : 0,
  };
}

function resolveObjectivePos(
  sim: ModeAdapterSimLike,
  obj: GauntletObjectiveLike,
  perceptionSnap: ModeAdapterPerceptionLike | null | undefined
): { x: number; z: number } | null {
  if (typeof obj.x === 'number' && Number.isFinite(obj.x) && typeof obj.z === 'number' && Number.isFinite(obj.z)) {
    return { x: obj.x, z: obj.z };
  }
  if (typeof obj.tx === 'number' && Number.isFinite(obj.tx) && typeof obj.tz === 'number' && Number.isFinite(obj.tz)) {
    return { x: (obj.tx + 0.5) * TILE_SIZE, z: (obj.tz + 0.5) * TILE_SIZE };
  }
  // Check known enemy buildings matching targetBuildingIds / targetBuildingType
  const enemyBlds = perceptionSnap?.knownEnemyBuildings ? Array.from(perceptionSnap.knownEnemyBuildings.values()) : [];
  if (Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0) {
    const found = enemyBlds.find((b) => obj.targetBuildingIds!.includes(b.id));
    if (found) return { x: found.x, z: found.z };
  }
  if (obj.targetBuildingType) {
    const found = enemyBlds.find((b) => b.type === obj.targetBuildingType);
    if (found) return { x: found.x, z: found.z };
  }
  // Check known landmarks matching targetLandmarkIds / targetLandmarkType
  const lms = perceptionSnap?.knownLandmarks || [];
  if (Array.isArray(obj.targetLandmarkIds) && obj.targetLandmarkIds.length > 0) {
    const found = lms.find((lm) => obj.targetLandmarkIds!.includes(lm.id));
    if (found) return { x: found.x, z: found.z };
  }
  if (obj.targetLandmarkType) {
    const found = lms.find((lm) => lm.type === obj.targetLandmarkType);
    if (found) return { x: found.x, z: found.z };
  }
  if (obj.sectorId) {
    const sec = sim.tacticalGauntlet?.sectors?.get(obj.sectorId);
    if (sec) return { x: sec.anchorX, z: sec.anchorZ };
  }
  return null;
}

function findNearestNanoKitCheckpoint(
  checkpoints: ReadonlyArray<Partial<GauntletCheckpoint>>,
  x: number,
  z: number
): (Partial<GauntletCheckpoint> & { x: number; z: number }) | null {
  let best: (Partial<GauntletCheckpoint> & { x: number; z: number }) | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < checkpoints.length; i++) {
    const cp = checkpoints[i];
    if (!cp || typeof cp.x !== 'number' || typeof cp.z !== 'number') continue;
    const isNano = Boolean(cp.grantNanoKit || cp.reinforcementType === 'nano_kit');
    if (!isNano) continue;
    // Prefer unreached Nano-Kit checkpoints slightly over already-triggered ones
    const d = Math.hypot(cp.x - x, cp.z - z) + (cp.reached ? 15 : 0);
    if (d < bestScore) {
      bestScore = d;
      best = cp as Partial<GauntletCheckpoint> & { x: number; z: number };
    }
  }
  return best;
}

/**
 * Co-op AI Ally adapter for `tactical_gauntlet`:
 *  - Pulls wounded units (< 45% HP) to Nano-Kit checkpoints
 *  - Routes Sappers to `skydrop_pad` landmarks and power-link blackout nodes
 *  - Keeps combat units grouped cohesively around the nearest active primary objective (`destroy`, `reach`, `capture`, `blackout`)
 */
export function runTacticalGauntletAllyStep(
  sim: ModeAdapterSimLike | null | undefined,
  teamId: number,
  myUnits: ReadonlyArray<AIUnitState>,
  perceptionSnap?: ModeAdapterPerceptionLike | null
): GauntletAllyStepResult {
  const empty: GauntletAllyStepResult = {
    active: false,
    objectiveId: null,
    objectiveKind: null,
    objectivePos: null,
    groupedUnitIds: [],
    sapperOrders: [],
    woundedRetreatIds: [],
    regrouping: false,
  };
  if (!sim) return empty;

  const tgSnap =
    perceptionSnap?.gauntletIntel ??
    sim.tacticalGauntlet?.getSnapshot?.() ??
    sim.tacticalGauntlet?.getState?.() ??
    null;
  const active = Boolean(
    tgSnap?.active ?? (sim.gameMode === 'tactical_gauntlet' && sim.tacticalGauntlet?.active !== false)
  );
  if (!active) return empty;

  const living = myUnits.filter((u) => u && u.hp > 0 && !u.garrisonedIn);
  if (living.length === 0) return { ...empty, active: true };

  const checkpoints = tgSnap?.checkpoints || [];
  const objectives = tgSnap?.objectives || [];
  const landmarks = perceptionSnap?.knownLandmarks || [];
  const enemyBlds: KnownEnemyBuilding[] = perceptionSnap?.knownEnemyBuildings
    ? Array.from(perceptionSnap.knownEnemyBuildings.values())
    : [];
  const enemyUnits: KnownEnemyUnit[] = perceptionSnap?.knownEnemyUnits
    ? Array.from(perceptionSnap.knownEnemyUnits.values())
    : [];

  // 1. Pull wounded units (< 45% HP) to nearest Nano-Kit checkpoint
  const woundedRetreatIds: number[] = [];
  const healthyUnits: AIUnitState[] = [];
  for (let i = 0; i < living.length; i++) {
    const u = living[i];
    const maxHp = Math.max(1, u.maxHp || UNITS[u.type]?.hp || 100);
    if (u.hp / maxHp < GAUNTLET_WOUNDED_HP_FRAC) {
      const nanoCp = findNearestNanoKitCheckpoint(checkpoints, u.x, u.z);
      if (nanoCp) {
        sim.issueMove?.([u.id], nanoCp.x, nanoCp.z, { attackMove: false });
        woundedRetreatIds.push(u.id);
        continue;
      }
    }
    healthyUnits.push(u);
  }

  const sappers = healthyUnits.filter((u) => u.type === 'engineer' || u.isEngineer);
  const combatSquad = healthyUnits.filter((u) => u.type !== 'engineer' && !u.isEngineer);

  // Squad centroid
  const refGroup = combatSquad.length > 0 ? combatSquad : healthyUnits;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < refGroup.length; i++) {
    cx += refGroup[i].x;
    cz += refGroup[i].z;
  }
  cx /= Math.max(1, refGroup.length);
  cz /= Math.max(1, refGroup.length);

  // 2. Pick nearest active primary objective (fallback to incomplete secondary)
  const incompletePrimary = objectives.filter((o) => o && !o.completed && !o.failed && o.priority !== 'secondary');
  const candidateObjs =
    incompletePrimary.length > 0 ? incompletePrimary : objectives.filter((o) => o && !o.completed && !o.failed);

  let chosenObj: GauntletObjectiveLike | null = null;
  let chosenPos: { x: number; z: number } | null = null;
  let bestObjDist = Infinity;
  for (let i = 0; i < candidateObjs.length; i++) {
    const o = candidateObjs[i];
    const pos = resolveObjectivePos(sim, o, perceptionSnap);
    if (!pos) continue;
    const d = Math.hypot(pos.x - cx, pos.z - cz);
    if (d < bestObjDist) {
      bestObjDist = d;
      chosenObj = o;
      chosenPos = pos;
    }
  }

  // 3. Route Sappers to uncaptured skydrop_pads, power-link blackout nodes, or capture targets
  const sapperOrders: GauntletAllyStepResult['sapperOrders'] = [];
  const skydropPad = landmarks.find(
    (lm) => lm && lm.type === 'skydrop_pad' && lm.owner !== teamId && !sim.isAllyTeam?.(teamId, lm.owner)
  );
  const blackoutObj = candidateObjs.find((o) => o.kind === 'blackout') ?? null;
  const blackoutPos = blackoutObj ? resolveObjectivePos(sim, blackoutObj, perceptionSnap) : null;
  const enemyPowerNode = enemyBlds.find((b) => b.type === 'power' || b.type === 'geotap') ?? null;

  for (let si = 0; si < sappers.length; si++) {
    const sap = sappers[si];
    if (skydropPad && Math.hypot(skydropPad.x - sap.x, skydropPad.z - sap.z) <= 55) {
      const sent = sim.executeNetCommand?.(teamId, 'captureLandmark', {
        unitIds: [sap.id],
        landmarkId: skydropPad.id,
      });
      if (!sent) {
        sim.issueMove?.([sap.id], skydropPad.x, skydropPad.z, { attackMove: false });
      }
      sapperOrders.push({ unitId: sap.id, action: 'skydrop_pad', targetX: skydropPad.x, targetZ: skydropPad.z });
      continue;
    }

    if (blackoutObj && (enemyPowerNode || blackoutPos)) {
      if (enemyPowerNode) {
        sim.issueEngineerAction?.([sap.id], enemyPowerNode.id);
        sapperOrders.push({ unitId: sap.id, action: 'blackout', targetX: enemyPowerNode.x, targetZ: enemyPowerNode.z });
      } else if (blackoutPos) {
        sim.issueMove?.([sap.id], blackoutPos.x, blackoutPos.z, { attackMove: false });
        sapperOrders.push({ unitId: sap.id, action: 'blackout', targetX: blackoutPos.x, targetZ: blackoutPos.z });
      }
      continue;
    }

    if (chosenObj && chosenObj.kind === 'capture' && chosenPos) {
      const targetLm = landmarks.find(
        (lm) =>
          lm &&
          lm.owner !== teamId &&
          !sim.isAllyTeam?.(teamId, lm.owner) &&
          Math.hypot(lm.x - chosenPos!.x, lm.z - chosenPos!.z) <= 8
      );
      if (targetLm) {
        const sent = sim.executeNetCommand?.(teamId, 'captureLandmark', {
          unitIds: [sap.id],
          landmarkId: targetLm.id,
        });
        if (!sent) sim.issueMove?.([sap.id], targetLm.x, targetLm.z, { attackMove: false });
      } else {
        sim.issueMove?.([sap.id], chosenPos.x, chosenPos.z, { attackMove: false });
      }
      sapperOrders.push({ unitId: sap.id, action: 'capture', targetX: chosenPos.x, targetZ: chosenPos.z });
      continue;
    }

    // Keep Sapper escorted near combat centroid so it stays protected
    sim.issueMove?.([sap.id], cx, cz, { attackMove: false });
    sapperOrders.push({ unitId: sap.id, action: 'escort', targetX: cx, targetZ: cz });
  }

  // 4. Keep combat squad cohesive around the nearest active primary objective
  const groupedUnitIds = combatSquad.map((u) => u.id);
  let regrouping = false;
  if (combatSquad.length > 0 && chosenObj && chosenPos) {
    let maxSpread = 0;
    for (let i = 0; i < combatSquad.length; i++) {
      const d = Math.hypot(combatSquad[i].x - cx, combatSquad[i].z - cz);
      if (d > maxSpread) maxSpread = d;
    }

    if (combatSquad.length >= 2 && maxSpread > GAUNTLET_SQUAD_SPLIT_SPREAD) {
      // Regroup squad at centroid before pushing to avoid splitting into sector alarms
      regrouping = true;
      sim.issueMove?.(groupedUnitIds, cx, cz, { attackMove: true });
    } else if (chosenObj.kind === 'destroy' || chosenObj.kind === 'blackout') {
      const directBuilding = enemyBlds.find((b) => {
        if (Array.isArray(chosenObj!.targetBuildingIds) && chosenObj!.targetBuildingIds.includes(b.id)) return true;
        if (chosenObj!.targetBuildingType && b.type === chosenObj!.targetBuildingType) {
          return Math.hypot(b.x - chosenPos!.x, b.z - chosenPos!.z) <= 18;
        }
        return Math.hypot(b.x - chosenPos!.x, b.z - chosenPos!.z) <= 12;
      });
      const directUnit = enemyUnits.find((eu) => {
        if (Array.isArray(chosenObj!.targetUnitIds) && chosenObj!.targetUnitIds.includes(eu.id)) return true;
        return false;
      });

      if (directBuilding && Math.hypot(directBuilding.x - cx, directBuilding.z - cz) <= 22) {
        sim.issueAttack?.(groupedUnitIds, directBuilding.id);
      } else if (directUnit && Math.hypot(directUnit.x - cx, directUnit.z - cz) <= 22) {
        sim.issueAttack?.(groupedUnitIds, directUnit.id);
      } else {
        sim.issueMove?.(groupedUnitIds, chosenPos.x, chosenPos.z, { attackMove: true });
      }
    } else {
      // 'reach' or 'capture'
      sim.issueMove?.(groupedUnitIds, chosenPos.x, chosenPos.z, { attackMove: true });
    }
  }

  return {
    active: true,
    objectiveId: chosenObj?.id ?? null,
    objectiveKind: chosenObj?.kind ?? null,
    objectivePos: chosenPos,
    groupedUnitIds,
    sapperOrders,
    woundedRetreatIds,
    regrouping,
  };
}

/**
 * Determines whether a `nomadic_mcv` AI should proactively pack and relocate:
 *  - Triggers when `stagnantCampSec >= 70` (ahead of the 90s Creeping Cataclysm threshold)
 *  - Triggers when local reserves drop below 35% AND a rich explored Starfire Oasis ping exists
 *  - Triggers when local reserves are depleted
 */
export function shouldNomadicRelocateProactively(
  nomadicIntel: (Partial<NomadicPerceptionIntel> & { stagnantCampSec?: number }) | null | undefined,
  stagnantCampSec?: number
): NomadicRelocationAdvice {
  if (!nomadicIntel || !nomadicIntel.active) {
    return { shouldRelocate: false, reason: null, urgency: 'none' };
  }

  const campSec =
    typeof stagnantCampSec === 'number' && Number.isFinite(stagnantCampSec)
      ? stagnantCampSec
      : typeof nomadicIntel.stagnantCampSec === 'number' && Number.isFinite(nomadicIntel.stagnantCampSec)
        ? nomadicIntel.stagnantCampSec
        : 0;

  if (campSec >= NOMADIC_STAGNANT_RELOCATE_SEC) {
    return {
      shouldRelocate: true,
      reason: 'stagnant_camp_cataclysm',
      urgency: campSec >= 82 ? 'critical' : 'high',
    };
  }

  const reserves = nomadicIntel.localReserves;
  if (reserves?.depleted) {
    return {
      shouldRelocate: true,
      reason: 'reserves_depleted',
      urgency: 'high',
    };
  }

  const rawPct = reserves?.combinedPct ?? reserves?.vitrixPct ?? 1.0;
  const normPct = rawPct > 1.0 ? rawPct / 100 : rawPct;
  const oases = (nomadicIntel.knownOasisPings || []).filter((op) => op && op.explored);

  if (normPct < NOMADIC_LOW_RESERVES_FRAC && oases.length > 0) {
    const homeX = reserves?.homeX ?? WORLD_SIZE * 0.5;
    const homeZ = reserves?.homeZ ?? WORLD_SIZE * 0.5;
    let bestOasis = oases[0];
    let bestDist = Math.hypot(bestOasis.x - homeX, bestOasis.z - homeZ);
    for (let i = 1; i < oases.length; i++) {
      const d = Math.hypot(oases[i].x - homeX, oases[i].z - homeZ);
      if (d < bestDist) {
        bestDist = d;
        bestOasis = oases[i];
      }
    }
    return {
      shouldRelocate: true,
      reason: 'low_reserves_oasis',
      urgency: 'medium',
      oasisTarget: { x: bestOasis.x, z: bestOasis.z },
    };
  }

  return { shouldRelocate: false, reason: null, urgency: 'none' };
}

/**
 * Picks the lowest-priority expendable non-Yard structure to sell when at `buildingCap`
 * in `nomadic_mcv` so the AI can build `tech`, `helipad`, or `radar` without deadlocking.
 */
export function pickNomadicBuildingToSellForCap(
  myBuildings: ReadonlyArray<AIBuildingState>,
  desiredType: string,
  buildingCap?: number
): AIBuildingState | null {
  if (!NOMADIC_HIGH_PRIORITY_BUILDINGS.has(desiredType)) return null;

  const liveNonWalls = myBuildings.filter((b) => b && b.hp > 0 && !WALL_TYPES.has(b.type));
  if (typeof buildingCap === 'number' && Number.isFinite(buildingCap) && liveNonWalls.length < buildingCap) {
    return null;
  }

  const counts = new Map<string, number>();
  for (let i = 0; i < liveNonWalls.length; i++) {
    const t = liveNonWalls[i].type;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }

  // Lower rank = sell first
  const sellRank = (b: AIBuildingState): number => {
    const t = b.type;
    if (t === desiredType) return Infinity;
    if (t === 'yard' || t === 'wonder' || t === 'superweapon' || t === 'tech' || t === 'helipad' || t === 'radar') {
      return Infinity;
    }
    if (t === 'silo') return 1;
    if (t === 'alloysilo') return 2;
    if (t === 'turret') return (counts.get('turret') ?? 0) >= 2 ? 3 : 5;
    if (t === 'sam') return (counts.get('sam') ?? 0) >= 2 ? 4 : 6;
    if (t === 'repairbay') return 7;
    if (t === 'extractor') return (counts.get('extractor') ?? 0) >= 2 ? 8 : Infinity;
    if (t === 'droidbay') return (counts.get('droidbay') ?? 0) >= 2 ? 9 : Infinity;
    if (t === 'refinery') return (counts.get('refinery') ?? 0) >= 2 ? 10 : Infinity;
    if (t === 'power') return (counts.get('power') ?? 0) >= 3 ? 11 : Infinity;
    return Infinity;
  };

  let best: AIBuildingState | null = null;
  let bestRank = Infinity;
  let bestHpFrac = Infinity;

  for (let i = 0; i < liveNonWalls.length; i++) {
    const b = liveNonWalls[i];
    const rank = sellRank(b);
    if (!Number.isFinite(rank)) continue;
    const hpFrac = b.maxHp > 0 ? b.hp / b.maxHp : 1;
    if (rank < bestRank || (rank === bestRank && hpFrac < bestHpFrac)) {
      bestRank = rank;
      bestHpFrac = hpFrac;
      best = b;
    }
  }

  return best;
}

/**
 * Returns Doomsday (`superweapon_race`) strategic counter-plan adjustments for factions
 * that cannot build `aegis_dome` (`ironbloom`, `chitin`, `rustborn`).
 */
export function getDoomsdayNonShieldAdjustments(
  factionId: string,
  doomsdayActive: boolean
): DoomsdayNonShieldAdjustments {
  if (doomsdayActive && NON_SHIELD_FACTIONS.has((factionId || '').toLowerCase())) {
    return {
      isNonShieldFaction: true,
      minStructureSpread: 12,
      earlyAggressionMult: 1.35,
      preferPowerSnipe: true,
    };
  }
  return {
    isNonShieldFaction: false,
    minStructureSpread: 0,
    earlyAggressionMult: 1.0,
    preferPowerSnipe: false,
  };
}
