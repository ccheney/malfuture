/**
 * Faction-Specific Tactical Micro & Active-Command Mastery (all 5 factions).
 *
 * Strictly command-driven: all actions execute via `sim.executeNetCommand`,
 * `sim.issueMove`, or `sim.issueAttack` (zero direct simulation state mutation).
 * Strictly Fog-of-War pure: reads only live-visible enemies, FoW-gated perception,
 * own units/buildings, and explored/friendly map state.
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { COMBAT_RULES, FACTION_MECHANICS_CONSTANTS, UNITS, resolveUnitDef } from '../config.js';
import { CRYSTAL_VIRIDIAN } from '../crystalSim.js';
import type { FactionVisibleEnemy } from './factionPowers.js';
import type { AIInfluenceMap } from './influenceMap.js';
import type {
  AIBuildingState,
  AIFogLike,
  AIPerceptionSnapshot,
  AISimulationLike,
  AITeamState,
  AIUnitState,
} from './perception.js';

export interface FactionTacticsSimLike extends AISimulationLike {
  crystalSim?:
    | (NonNullable<AISimulationLike['crystalSim']> & {
        roots?: Float32Array;
      })
    | null;
  strategy?:
    | (NonNullable<AISimulationLike['strategy']> & {
        getDoctrineBonuses?: (team: number) => {
          fastCloak?: boolean;
          spawnScrapTier1?: boolean;
          fastPackConvoy?: boolean;
          [key: string]: unknown;
        } | null;
      })
    | null;
}

export interface FactionTacticsState {
  kitingCooldowns: Map<number, number>;
  scrapRouteCooldowns: Map<number, number>;
  weldEscortCooldowns: Map<number, number>;
  vitrixStageCooldowns: Map<number, number>;
  cloakStageStartedAt: Map<number, number>;
  convoyMoveCooldowns: Map<number, number>;
  morphReadyAt: number;
  convoyPackReadyAt: number;
}

export interface FactionTacticsContext {
  sim: FactionTacticsSimLike;
  team: number;
  teamState: AITeamState;
  myBuildings: readonly AIBuildingState[];
  myUnits: readonly AIUnitState[];
  visibleUnits: readonly FactionVisibleEnemy[];
  visibleBuildings: readonly FactionVisibleEnemy[];
  fog: AIFogLike | null;
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null;
  influenceMap?: AIInfluenceMap | null;
  home: { x: number; z: number };
  retreatingUnitIds?: Pick<ReadonlySet<number>, 'has'>;
  reservedUnitIds?: ReadonlySet<number>;
  state?: FactionTacticsState;
  nomadicMigrating?: boolean;
  nomadicMigrationTarget?: { x: number; z: number } | null;
  hasScrapFortressDoctrine?: boolean;
}

export interface FactionTacticsResult {
  factionId: string;
  actionsIssued: string[];
}

export interface FrontFacingStepResult {
  x: number;
  z: number;
  expectedDot: number;
  avoidsRearArc: boolean;
}

const IRONBLOOM_HEAVY_ARMOR = new Set<string>(FACTION_MECHANICS_CONSTANTS.ironbloom.heavyHullTypes);
const IRONBLOOM_WELD_TARGETS = new Set<string>(['tank', 'flamer', 'railgun', 'leviathan', 'siege']);
const GLASSBONE_CLOAK_TYPES = new Set<string>(FACTION_MECHANICS_CONSTANTS.glassbone.stealthUnitTypes);
const AURELIA_SHIELD_HOVER = new Set<string>(['tank', 'skimmer', 'railgun']);
const AURELIA_STRAFE_TYPES = new Set<string>(['tank', 'skimmer']);
const RUSTBORN_PACKABLE = new Set<string>(FACTION_MECHANICS_CONSTANTS.rustborn.packableFacilityTypes);
const NON_COMBAT_TYPES = new Set<string>(['harvester', 'salvager', 'mcv', 'towrig', 'engineer']);

export function createFactionTacticsState(): FactionTacticsState {
  return {
    kitingCooldowns: new Map(),
    scrapRouteCooldowns: new Map(),
    weldEscortCooldowns: new Map(),
    vitrixStageCooldowns: new Map(),
    cloakStageStartedAt: new Map(),
    convoyMoveCooldowns: new Map(),
    morphReadyAt: 0,
    convoyPackReadyAt: 0,
  };
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function isCompletedOnline(b: AIBuildingState): boolean {
  return b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && !b.poweredOff;
}

function isAvailableCombat(u: AIUnitState, retreating: Pick<ReadonlySet<number>, 'has'>): boolean {
  return (
    u.hp > 0 &&
    !u.garrisonedIn &&
    !u.isDecoy &&
    !u.morphing &&
    !((u.morphProgress ?? 0) > 0) &&
    !u.isMcv &&
    !u.isEngineer &&
    !NON_COMBAT_TYPES.has(u.type) &&
    !retreating.has(u.id)
  );
}

function findNearestEnemy(
  x: number,
  z: number,
  enemies: readonly FactionVisibleEnemy[],
  maxDist: number,
  groundOnly = false
): { enemy: FactionVisibleEnemy; dist: number } | null {
  let best: FactionVisibleEnemy | null = null;
  let bestDist = maxDist;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || e.isDecoy) continue;
    if (e.hp !== undefined && e.hp <= 0) continue;
    if (groundOnly && e.flying) continue;
    const d = dist(x, z, e.x, e.z);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best ? { enemy: best, dist: bestDist } : null;
}

function resolveDeltaCost(
  sim: FactionTacticsSimLike,
  team: number,
  fromType: string,
  toType: string,
  factionId: string
): { credits: number; alloy: number } | null {
  const fromDef = resolveUnitDef(fromType, factionId) ?? UNITS[fromType];
  const toDef = resolveUnitDef(toType, factionId) ?? UNITS[toType];
  if (!fromDef || !toDef) return null;
  const eff = (v: number): number =>
    typeof sim.getEffectiveCost === 'function' ? sim.getEffectiveCost(team, v, 'unit') : v;
  return {
    credits: Math.max(0, eff(toDef.cost || 0) - eff(fromDef.cost || 0)),
    alloy: Math.max(0, eff(toDef.alloyCost || 0) - eff(fromDef.alloyCost || 0)),
  };
}

// ============================================================================
// Pure Tactical Helpers (Exported for Reuse & Testing)
// ============================================================================

/**
 * Ironbloom directional armor movement helper.
 * Ironbloom heavy hulls take `0.75x` damage in front 120 deg (`dot >= 0.5`) and `1.15x`
 * in rear 90 deg (`dot <= -0.707`). Walking straight away from a threat turns yaw to
 * `dot = -1.0` (rear arc); stepping obliquely at `+/-112 deg` creates separation while
 * keeping `dot ≈ -0.37 > -0.707`, strictly avoiding the rear armor penalty.
 */
export function computeFrontFacingStep(
  unit: { id?: number; x: number; z: number; yaw?: number },
  threatPos: { x: number; z: number },
  opts?: { mode?: 'retreat' | 'advance'; stepDist?: number; sideSign?: 1 | -1 }
): FrontFacingStepResult {
  const mode = opts?.mode ?? 'retreat';
  const stepDist = opts?.stepDist ?? 3.5;
  const sideSign = opts?.sideSign ?? ((unit.id ?? 0) % 2 === 0 ? 1 : -1);

  const tx = threatPos.x - unit.x;
  const tz = threatPos.z - unit.z;
  const tLen = Math.hypot(tx, tz);
  if (tLen < 1e-5) {
    return { x: unit.x, z: unit.z, expectedDot: 1.0, avoidsRearArc: true };
  }
  const ux = tx / tLen;
  const uz = tz / tLen;
  const px = -uz * sideSign;
  const pz = ux * sideSign;

  // Oblique angle from threat direction: 112 deg for safe step-back (cos ≈ -0.375), 28 deg for front-armored advance (cos ≈ 0.883)
  const angleRad = mode === 'advance' ? (28 * Math.PI) / 180 : (112 * Math.PI) / 180;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const mx = ux * c + px * s;
  const mz = uz * c + pz * s;

  const nx = clamp(unit.x + mx * stepDist, 3, WORLD_SIZE - 3);
  const nz = clamp(unit.z + mz * stepDist, 3, WORLD_SIZE - 3);
  const stepX = nx - unit.x;
  const stepZ = nz - unit.z;
  const stepLen = Math.hypot(stepX, stepZ) || 1;
  const expectedDot = (stepX * ux + stepZ * uz) / stepLen;
  return {
    x: nx,
    z: nz,
    expectedDot,
    avoidsRearArc: expectedDot > FACTION_MECHANICS_CONSTANTS.ironbloom.rearArmorDotThreshold,
  };
}

/**
 * Returns whether a unit is eligible to traverse water/ford flanking corridors.
 * Glassbone `droid` (hover override) and hover/flying units qualify.
 */
export function isGlassboneWaterFlankEligible(
  unit: Pick<AIUnitState, 'type' | 'hover' | 'flying'>,
  factionId = 'glassbone'
): boolean {
  if (unit.flying || unit.hover) return true;
  const def = resolveUnitDef(unit.type, factionId);
  if (def?.canCrossWater || def?.movementClass === 'hover' || def?.flying) return true;
  return factionId === 'glassbone' && unit.type === 'droid';
}

/**
 * Finds the best nearby walkable Vitrix crystal/root tile for Chitin staging or
 * wounded regeneration (`+8 HP/s` on mycelial Vitrix turf).
 */
export function findChitinVitrixStagingSpot(
  sim: FactionTacticsSimLike,
  origin: { x: number; z: number },
  opts?: {
    searchRadius?: number;
    influenceMap?: AIInfluenceMap | null;
    preferToward?: { x: number; z: number } | null;
    fog?: AIFogLike | null;
  }
): { x: number; z: number; rootDensity: number } | null {
  const cs = sim.crystalSim;
  if (!cs || (!cs.roots && !cs.amount)) return null;

  const mapSize = sim.map?.size ?? MAP_SIZE;
  const searchR = opts?.searchRadius ?? 22.0;
  const radTiles = Math.max(2, Math.ceil(searchR / TILE_SIZE));
  const originTx = clamp(Math.floor(origin.x / TILE_SIZE), 0, mapSize - 1);
  const originTz = clamp(Math.floor(origin.z / TILE_SIZE), 0, mapSize - 1);
  const walkGrid = sim.map?.walkGrid;
  const bldGrid = sim.pathfinder?.buildingGrid;

  let best: { x: number; z: number; rootDensity: number } | null = null;
  let bestScore = -Infinity;

  for (let dz = -radTiles; dz <= radTiles; dz += 2) {
    for (let dx = -radTiles; dx <= radTiles; dx += 2) {
      const tx = originTx + dx;
      const tz = originTz + dz;
      if (tx < 1 || tz < 1 || tx >= mapSize - 1 || tz >= mapSize - 1) continue;
      const idx = tz * mapSize + tx;
      if (walkGrid && walkGrid[idx] === 0) continue;
      if (bldGrid && bldGrid[idx] !== 0) continue;

      const rootVal = cs.roots ? (cs.roots[idx] ?? 0) : 0;
      const amtVal = cs.amount ? (cs.amount[idx] ?? 0) : 0;
      const variantVal = cs.variant ? (cs.variant[idx] ?? 0) : 0;
      const hasViridian = amtVal > 0 && (variantVal === 0 || variantVal === CRYSTAL_VIRIDIAN);
      if (rootVal < 0.25 && !hasViridian) continue;

      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      if (opts?.fog?.isWorldExplored && !opts.fog.isWorldExplored(wx, wz)) continue;
      const d = dist(origin.x, origin.z, wx, wz);
      if (d > searchR) continue;

      const threat = opts?.influenceMap?.sample?.('threat', wx, wz) ?? 0;
      const towardBonus = opts?.preferToward ? -dist(wx, wz, opts.preferToward.x, opts.preferToward.z) * 0.08 : 0;
      const density = rootVal + (hasViridian ? 0.5 : 0);
      const score = density * 10.0 - threat * 2.5 - d * 0.22 + towardBonus;
      if (score > bestScore) {
        bestScore = score;
        best = { x: wx, z: wz, rootDensity: density };
      }
    }
  }
  return best;
}

/**
 * Aurelia fire-on-move hover circle-strafing waypoint for hover `tank` and `skimmer`.
 * Orbits tangentially around `threatPos` while maintaining an optimal firing band so
 * Aurelia hover armor kites slower ground units without halting fire.
 */
export function computeHoverStrafePoint(
  unit: { id?: number; type: string; x: number; z: number; weapon?: { range?: number } | null },
  threatPos: { x: number; z: number },
  opts?: {
    preferredRange?: number;
    strafeStep?: number;
    direction?: 1 | -1;
    pathfinder?: AISimulationLike['pathfinder'];
  }
): { x: number; z: number } {
  const wRange = unit.weapon?.range ?? resolveUnitDef(unit.type, 'aurelia')?.weapon?.range ?? 10.5;
  const prefR = opts?.preferredRange ?? wRange * 0.82;
  const step = opts?.strafeStep ?? 5.5;
  const primaryDir: 1 | -1 = opts?.direction ?? ((unit.id ?? 0) % 2 === 0 ? 1 : -1);

  const dx = unit.x - threatPos.x;
  const dz = unit.z - threatPos.z;
  const d = Math.hypot(dx, dz) || 1;
  const rx = dx / d;
  const rz = dz / d;

  // Radial bias: step out if too close, nudge slightly in if near max weapon range
  const radialBias = d < prefR * 0.8 ? 0.55 : d > prefR * 1.05 ? -0.35 : 0.1;

  const tryDir = (dir: 1 | -1): { x: number; z: number } => {
    const tx = -rz * dir;
    const tz = rx * dir;
    const vx = tx * 0.88 + rx * radialBias;
    const vz = tz * 0.88 + rz * radialBias;
    const vLen = Math.hypot(vx, vz) || 1;
    return {
      x: clamp(unit.x + (vx / vLen) * step, 4, WORLD_SIZE - 4),
      z: clamp(unit.z + (vz / vLen) * step, 4, WORLD_SIZE - 4),
    };
  };

  const candA = tryDir(primaryDir);
  if (
    opts?.pathfinder?.isWorldWalkable &&
    !opts.pathfinder.isWorldWalkable(candA.x, candA.z, { movementClass: 'hover' })
  ) {
    const candB = tryDir((primaryDir === 1 ? -1 : 1) as 1 | -1);
    if (opts.pathfinder.isWorldWalkable(candB.x, candB.z, { movementClass: 'hover' })) {
      return candB;
    }
  }
  return candA;
}

/**
 * Packs completed Rustborn `factory` and `droidbay` buildings instead of selling them
 * during `nomadic_mcv` migration. Returns IDs of buildings that started packing.
 */
export function packRustbornFacilitiesForMigration(
  sim: FactionTacticsSimLike,
  team: number,
  myBuildings: readonly AIBuildingState[]
): number[] {
  const packedIds: number[] = [];
  for (let i = 0; i < myBuildings.length; i++) {
    const b = myBuildings[i];
    if (!b || b.team !== team || b.hp <= 0) continue;
    if (!RUSTBORN_PACKABLE.has(b.type) || b.packing || (b.buildProgress ?? 1.0) < 1.0) continue;
    if (sim.executeNetCommand?.(team, 'packFacility', { buildingId: b.id })) {
      packedIds.push(b.id);
    }
  }
  return packedIds;
}

/**
 * Computes a safe forward staging coordinate for a packed Rustborn mobile facility trailer.
 */
export function computeRustbornForwardStagePoint(ctx: {
  home: { x: number; z: number };
  perceptionSnap?: Partial<AIPerceptionSnapshot> | null;
  influenceMap?: AIInfluenceMap | null;
  nomadicMigrationTarget?: { x: number; z: number } | null;
}): { x: number; z: number } {
  if (ctx.nomadicMigrationTarget) {
    return {
      x: clamp(ctx.nomadicMigrationTarget.x, 8, WORLD_SIZE - 8),
      z: clamp(ctx.nomadicMigrationTarget.z, 8, WORLD_SIZE - 8),
    };
  }

  let anchorX = WORLD_SIZE * 0.5;
  let anchorZ = WORLD_SIZE * 0.5;
  const bases = ctx.perceptionSnap?.inferredEnemyBases ?? [];
  const knownBlds = Array.from(ctx.perceptionSnap?.knownEnemyBuildings?.values() ?? []);
  if (knownBlds.length > 0) {
    let bestD = Infinity;
    for (let i = 0; i < knownBlds.length; i++) {
      const d = dist(ctx.home.x, ctx.home.z, knownBlds[i].x, knownBlds[i].z);
      if (d < bestD) {
        bestD = d;
        anchorX = knownBlds[i].x;
        anchorZ = knownBlds[i].z;
      }
    }
  } else if (bases.length > 0) {
    anchorX = bases[0].x;
    anchorZ = bases[0].z;
  }

  // Forward staging ~42% from home toward enemy base (at least 22u forward when space allows)
  const dx = anchorX - ctx.home.x;
  const dz = anchorZ - ctx.home.z;
  const dLen = Math.hypot(dx, dz) || 1;
  const forwardDist = clamp(dLen * 0.42, 22.0, Math.max(22.0, dLen - 28.0));
  const rawX = clamp(ctx.home.x + (dx / dLen) * forwardDist, 10, WORLD_SIZE - 10);
  const rawZ = clamp(ctx.home.z + (dz / dLen) * forwardDist, 10, WORLD_SIZE - 10);

  const safe = ctx.influenceMap?.findSafestTile?.(rawX, rawZ, 0, 14);
  if (safe && safe.threat <= 4.0) {
    return { x: safe.x, z: safe.z };
  }
  return { x: rawX, z: rawZ };
}

// ============================================================================
// Per-Faction Tactical Handlers
// ============================================================================

function runIronbloomTactics(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  reserved: ReadonlySet<number>,
  now: number,
  actions: string[]
): void {
  const { sim, team, myUnits, visibleUnits, visibleBuildings, teamState, home } = ctx;

  // Only deploy for a target the spotters can still see. A remembered
  // building outside current vision can otherwise pin a siege unit forever.
  const optics = teamState.research?.has('upg_sat_optics') ? COMBAT_RULES.research.opticsRangeMult : 1;
  const reach = (UNITS.siege.weapon?.range ?? 21) * FACTION_MECHANICS_CONSTANTS.ironbloom.siegeAnchorRangeMult * optics;
  const siegeTargets: Array<{ x: number; z: number }> = [
    ...visibleUnits.filter((e) => !e.flying && !e.isDecoy),
    ...visibleBuildings,
  ];
  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (u.type !== 'siege' || u.hp <= 0 || u.hasRelicId != null) continue;
    const isAnchored = Boolean(u.anchored || u.anchorTarget === true);
    let nearest = Infinity;
    for (let ti = 0; ti < siegeTargets.length; ti++) {
      const d = dist(u.x, u.z, siegeTargets[ti].x, siegeTargets[ti].z);
      if (d < nearest) nearest = d;
    }
    const isRet = retreating.has(u.id);
    const shouldAnchor = !isAnchored && !isRet && nearest >= 13.0 && nearest <= reach - 1;
    const shouldUnanchor = isAnchored && (isRet || nearest > reach || nearest < 8.5);
    if (shouldAnchor || shouldUnanchor) {
      const ok =
        sim.executeNetCommand?.(team, 'toggleAnchor', { unitIds: [u.id] }) ||
        Boolean(sim.toggleSiegeAnchor?.(team, [u.id]));
      if (ok) actions.push(shouldAnchor ? `ironbloom:anchor:${u.id}` : `ironbloom:unanchor:${u.id}`);
    }
  }

  // 2. Cybertruck (scout) Weld Aura (+6 HP/s within 4u) escort for damaged armored columns
  const damagedArmor = myUnits
    .filter((u) => IRONBLOOM_WELD_TARGETS.has(u.type) && u.hp > 0 && u.hp < u.maxHp * 0.92 && !u.garrisonedIn)
    .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp));

  if (damagedArmor.length > 0) {
    const availableScouts = myUnits.filter(
      (u) =>
        u.type === 'scout' &&
        u.hp > 0 &&
        u.hasRelicId == null &&
        !retreating.has(u.id) &&
        !reserved.has(u.id) &&
        (u.state === 'IDLE' || u.state === 'ATTACK_MOVE' || u.state === 'MOVE' || !u.state) &&
        (st.weldEscortCooldowns.get(u.id) ?? 0) <= now
    );
    const maxEscorts = Math.min(2, availableScouts.length);
    for (let si = 0; si < maxEscorts; si++) {
      const scout = availableScouts[si];
      const patient = damagedArmor[si % damagedArmor.length];
      if (dist(scout.x, scout.z, patient.x, patient.z) <= FACTION_MECHANICS_CONSTANTS.ironbloom.weldAuraRadius - 0.8) {
        continue;
      }
      // Position ~2.2u behind the armored hull toward home so Cybertruck stays protected inside 4u aura
      const hx = home.x - patient.x;
      const hz = home.z - patient.z;
      const hLen = Math.hypot(hx, hz) || 1;
      const ex = clamp(patient.x + (hx / hLen) * 2.2, 3, WORLD_SIZE - 3);
      const ez = clamp(patient.z + (hz / hLen) * 2.2, 3, WORLD_SIZE - 3);
      st.weldEscortCooldowns.set(scout.id, now + 2.5);
      sim.issueMove?.([scout.id], ex, ez, { attackMove: false });
      actions.push(`ironbloom:weld_escort:${scout.id}->${patient.id}`);
    }
  }

  // 3. Directional armor oblique step-back for heavy hulls under close pressure (avoid rear 90 deg arc)
  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (!IRONBLOOM_HEAVY_ARMOR.has(u.type) || !isAvailableCombat(u, retreating) || u.hasRelicId != null) continue;
    if (u.hp / Math.max(1, u.maxHp) >= 0.65) continue;
    if ((st.kitingCooldowns.get(u.id) ?? 0) > now) continue;
    const threat = findNearestEnemy(u.x, u.z, visibleUnits, 9.5, true);
    if (!threat) continue;
    const step = computeFrontFacingStep(u, threat.enemy, { mode: 'retreat', stepDist: 3.5 });
    st.kitingCooldowns.set(u.id, now + 3.0);
    sim.issueMove?.([u.id], step.x, step.z, { attackMove: false });
    actions.push(`ironbloom:front_step:${u.id}`);
  }
}

function runGlassboneTactics(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  reserved: ReadonlySet<number>,
  now: number,
  actions: string[]
): void {
  const { sim, team, myBuildings, myUnits, visibleUnits, visibleBuildings } = ctx;
  const C = FACTION_MECHANICS_CONSTANTS.glassbone;
  const veilRadius = C.opticalVeilTiles * TILE_SIZE;
  const fastCloak = Boolean(sim.strategy?.getDoctrineBonuses?.(team)?.fastCloak);
  const stageHoldSec = fastCloak ? C.fastCloakDelaySec : C.cloakDelaySec;

  const onlinePylons = myBuildings.filter((b) => b.type === 'relay_pylon' && isCompletedOnline(b));
  const visAll = [...visibleUnits, ...visibleBuildings];

  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (!GLASSBONE_CLOAK_TYPES.has(u.type) || !isAvailableCombat(u, retreating)) continue;
    if (u.hasRelicId != null || reserved.has(u.id)) continue;

    // Find nearest online relay_pylon
    let nearestPylon: AIBuildingState | null = null;
    let nearestPylonDist = Infinity;
    for (let pi = 0; pi < onlinePylons.length; pi++) {
      const d = dist(u.x, u.z, onlinePylons[pi].x, onlinePylons[pi].z);
      if (d < nearestPylonDist) {
        nearestPylonDist = d;
        nearestPylon = onlinePylons[pi];
      }
    }
    const startedAt = st.cloakStageStartedAt.get(u.id);
    const nearEnemy = nearestPylon && findNearestEnemy(u.x, u.z, visAll, 24.0);
    // A permanent hold at a quiet pylon can pin every new patrol droid.
    // Release only a hold this tactic owns, leaving guard posts alone.
    if (!nearestPylon || (u.type === 'droid' && !nearEnemy)) {
      if (startedAt !== undefined) {
        st.cloakStageStartedAt.delete(u.id);
        if (u.stance === 'hold') {
          sim.executeNetCommand?.(team, 'setStance', { unitIds: [u.id], stance: 'aggressive' });
          actions.push(`glassbone:veil_release:${u.id}`);
        }
      }
      continue;
    }

    const inVeil = nearestPylonDist <= veilRadius;
    if (inVeil) {
      if (u.stealthed) {
        // Cloaked and enemy in ambush range: release into aggressive ambush burst (+35%/+50%)
        if (nearEnemy && nearEnemy.dist <= 20.0) {
          if (u.stance !== 'aggressive') {
            sim.executeNetCommand?.(team, 'setStance', { unitIds: [u.id], stance: 'aggressive' });
          }
          sim.issueAttack?.([u.id], nearEnemy.enemy.id);
          st.cloakStageStartedAt.delete(u.id);
          actions.push(`glassbone:ambush_release:${u.id}`);
        }
      } else {
        const heldElapsed = startedAt !== undefined ? now - startedAt : 0;
        const pointBlank = nearEnemy !== null && nearEnemy.dist <= 6.0;
        if (
          !pointBlank &&
          heldElapsed < stageHoldSec + 0.5 &&
          (u.state === 'IDLE' || u.stance === 'hold' || !u.state)
        ) {
          if (u.stance !== 'hold') {
            if (sim.executeNetCommand?.(team, 'setStance', { unitIds: [u.id], stance: 'hold' })) {
              st.cloakStageStartedAt.set(u.id, now);
              actions.push(`glassbone:veil_hold:${u.id}`);
            }
          }
        } else if (startedAt !== undefined && (pointBlank || heldElapsed >= stageHoldSec + 0.5)) {
          if (u.stance === 'hold') {
            sim.executeNetCommand?.(team, 'setStance', { unitIds: [u.id], stance: 'aggressive' });
          }
          st.cloakStageStartedAt.delete(u.id);
          actions.push(`glassbone:veil_release:${u.id}`);
        }
      }
    } else if ((u.state === 'IDLE' || !u.state) && nearestPylonDist <= 30.0 && !u.stealthed) {
      // Pull idle stealth raiders inside the forward Optical Veil to cloak before striking
      if ((st.kitingCooldowns.get(u.id) ?? 0) <= now) {
        const dx = u.x - nearestPylon.x;
        const dz = u.z - nearestPylon.z;
        const dLen = Math.hypot(dx, dz) || 1;
        const sx = clamp(nearestPylon.x + (dx / dLen) * 5.0, 4, WORLD_SIZE - 4);
        const sz = clamp(nearestPylon.z + (dz / dLen) * 5.0, 4, WORLD_SIZE - 4);
        st.kitingCooldowns.set(u.id, now + 4.0);
        sim.issueMove?.([u.id], sx, sz, { attackMove: false });
        if (u.stance !== 'hold' && sim.executeNetCommand?.(team, 'setStance', { unitIds: [u.id], stance: 'hold' })) {
          st.cloakStageStartedAt.set(u.id, now);
        }
        actions.push(`glassbone:veil_stage:${u.id}`);
      }
    }
  }
}

function runChitinTactics(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  now: number,
  actions: string[]
): void {
  const { sim, team, teamState, myBuildings, myUnits, visibleUnits, perceptionSnap, influenceMap } = ctx;
  const hasTech = myBuildings.some((b) => b.type === 'tech' && (b.buildProgress ?? 1.0) >= 1.0);
  const hasDroidBayOrFactory = myBuildings.some(
    (b) => (b.type === 'droidbay' || b.type === 'factory') && (b.buildProgress ?? 1.0) >= 1.0
  );

  // 1. Cocoon Morph: BOTH droid -> purge (vs garrisons/walls/infantry) AND tank -> siege/railgun
  if (hasTech && st.morphReadyAt <= now && !perceptionSnap?.underAttack) {
    let morphedAny = false;

    // 1a. droid -> purge when enemy garrisons, walls, or infantry clusters observed
    const enemyGarrisons = (perceptionSnap?.knownGarrisons ?? []).some(
      (g) => !g.destroyed && g.owner >= 0 && g.owner !== team && g.occupantCount > 0
    );
    const obsWalls = perceptionSnap?.observedThreats?.walls ?? 0;
    const obsInfantry = perceptionSnap?.observedThreats?.infantry ?? 0;
    const visEnemyInfantry = visibleUnits.filter(
      (e) => !e.isDecoy && (e.type === 'droid' || e.type === 'rocket' || e.type === 'purge')
    ).length;
    const wantsPurge = enemyGarrisons || obsWalls >= 2 || obsInfantry >= 3 || visEnemyInfantry >= 3;
    const purgeCount = myUnits.filter((u) => u.type === 'purge' && u.hp > 0).length;

    if (hasDroidBayOrFactory && wantsPurge && purgeCount < 4) {
      const eligibleDroids = myUnits.filter(
        (u) => u.type === 'droid' && isAvailableCombat(u, retreating) && u.hasRelicId == null && u.hp >= u.maxHp * 0.5
      );
      if (eligibleDroids.length >= 2) {
        const delta = resolveDeltaCost(sim, team, 'droid', 'purge', 'chitin');
        if (delta && (teamState.credits ?? 0) >= delta.credits + 120 && (teamState.alloy ?? 0) >= delta.alloy + 40) {
          const pick = eligibleDroids.find((u) => (u.vetRank ?? 0) >= 1) ?? eligibleDroids[0];
          const ok =
            sim.executeNetCommand?.(team, 'morphUnit', { unitIds: [pick.id], morphType: 'purge' }) ||
            Boolean(sim.startChitinMorph?.(team, [pick.id], 'purge'));
          if (ok) {
            st.morphReadyAt = now + 12.0;
            morphedAny = true;
            actions.push(`chitin:morph_purge:${pick.id}`);
          }
        }
      }
    }

    // 1b. tank -> siege / railgun
    if (!morphedAny) {
      const tanks = myUnits.filter(
        (u) => u.type === 'tank' && isAvailableCombat(u, retreating) && u.hasRelicId == null && u.hp >= u.maxHp * 0.5
      );
      if (tanks.length >= 2) {
        const cand = tanks.find((u) => (u.vetRank ?? 0) >= 1) ?? (tanks.length >= 3 ? tanks[0] : null);
        if (cand) {
          const siegeCount = myUnits.filter((u) => u.type === 'siege' && u.hp > 0).length;
          const railCount = myUnits.filter((u) => u.type === 'railgun' && u.hp > 0).length;
          const morphType = obsWalls >= 2 || siegeCount < railCount ? 'siege' : 'railgun';
          const delta = resolveDeltaCost(sim, team, 'tank', morphType, 'chitin');
          if (delta && (teamState.credits ?? 0) >= delta.credits + 150 && (teamState.alloy ?? 0) >= delta.alloy + 60) {
            const ok =
              sim.executeNetCommand?.(team, 'morphUnit', { unitIds: [cand.id], morphType }) ||
              Boolean(sim.startChitinMorph?.(team, [cand.id], morphType));
            if (ok) {
              st.morphReadyAt = now + 12.0;
              actions.push(`chitin:morph_${morphType}:${cand.id}`);
            }
          }
        }
      }
    }
  }

  // 2. Mycelial Vitrix turf staging: pull wounded idle/non-retreating Chitin units onto Vitrix roots (+8 HP/s)
  const cs = sim.crystalSim;
  if (cs && (cs.roots || cs.amount)) {
    const mapSize = sim.map?.size ?? MAP_SIZE;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!isAvailableCombat(u, retreating) || u.flying || u.hasRelicId != null) continue;
      if (u.hp / Math.max(1, u.maxHp) >= 0.72) continue;
      if (u.state !== 'IDLE' && u.state !== 'ATTACK_MOVE' && u.state) continue;
      if ((st.vitrixStageCooldowns.get(u.id) ?? 0) > now) continue;

      const curTx = clamp(Math.floor(u.x / TILE_SIZE), 0, mapSize - 1);
      const curTz = clamp(Math.floor(u.z / TILE_SIZE), 0, mapSize - 1);
      const curIdx = curTz * mapSize + curTx;
      const alreadyOnTurf = (cs.roots?.[curIdx] ?? 0) >= 0.25 || (cs.amount?.[curIdx] ?? 0) > 0;
      if (alreadyOnTurf) continue;

      const spot = findChitinVitrixStagingSpot(sim, u, { searchRadius: 20.0, influenceMap, fog: ctx.fog });
      if (spot) {
        st.vitrixStageCooldowns.set(u.id, now + 5.0);
        sim.issueMove?.([u.id], spot.x, spot.z, { attackMove: false });
        actions.push(`chitin:vitrix_regen:${u.id}`);
      }
    }
  }
}

function resolveShieldPullbackPoint(
  unit: AIUnitState,
  enemy: FactionVisibleEnemy,
  anchor: { x: number; z: number },
  sim: FactionTacticsSimLike,
  influenceMap?: AIInfluenceMap | null
): { x: number; z: number } {
  const awayAng = Math.atan2(unit.z - enemy.z, unit.x - enemy.x);
  const homeAng = Math.atan2(anchor.z - unit.z, anchor.x - unit.x);
  const mixX = Math.cos(awayAng) * 0.65 + Math.cos(homeAng) * 0.35;
  const mixZ = Math.sin(awayAng) * 0.65 + Math.sin(homeAng) * 0.35;
  const mixLen = Math.hypot(mixX, mixZ) || 1;
  const dest = {
    x: clamp(unit.x + (mixX / mixLen) * 9.0, 4, WORLD_SIZE - 4),
    z: clamp(unit.z + (mixZ / mixLen) * 9.0, 4, WORLD_SIZE - 4),
  };
  if (sim.pathfinder?.isWorldWalkable?.(dest.x, dest.z, { movementClass: 'hover' }) === false) {
    const safeTile = influenceMap?.findSafestTile?.(unit.x, unit.z, 4, 9);
    if (safeTile) return { x: safeTile.x, z: safeTile.z };
  }
  return dest;
}

function runAureliaTactics(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  now: number,
  actions: string[]
): void {
  const { sim, myBuildings, myUnits, visibleUnits, influenceMap, home } = ctx;
  const onlineDomes = myBuildings.filter((b) => b.type === 'aegis_dome' && isCompletedOnline(b));

  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (!AURELIA_SHIELD_HOVER.has(u.type) || !isAvailableCombat(u, retreating) || u.hasRelicId != null) continue;
    if ((st.kitingCooldowns.get(u.id) ?? 0) > now) continue;

    // 1. Personal Aegis Shield pullback when shieldHp <= 0 and hull < 80%
    if ((u.maxShieldHp ?? 0) > 0 && (u.shieldHp ?? 0) <= 0 && u.hp / Math.max(1, u.maxHp) < 0.8) {
      const threat = findNearestEnemy(u.x, u.z, visibleUnits, 18.0);
      if (!threat) continue;

      let anchor: { x: number; z: number } = home;
      let bestDomeDist = 36.0;
      for (let di = 0; di < onlineDomes.length; di++) {
        const d = dist(u.x, u.z, onlineDomes[di].x, onlineDomes[di].z);
        if (d < bestDomeDist) {
          bestDomeDist = d;
          anchor = onlineDomes[di];
        }
      }

      const pt = resolveShieldPullbackPoint(u, threat.enemy, anchor, sim, influenceMap);
      st.kitingCooldowns.set(u.id, now + 4.5);
      sim.issueMove?.([u.id], pt.x, pt.z, { attackMove: false });
      actions.push(`aurelia:shield_pullback:${u.id}`);
      continue;
    }

    // 2. Fire-on-move circle-strafing micro for hover tank & skimmer against slower ground threats
    if (AURELIA_STRAFE_TYPES.has(u.type)) {
      const threat = findNearestEnemy(u.x, u.z, visibleUnits, 13.5, true);
      if (!threat) continue;
      const ownSpeed = u.speed ?? resolveUnitDef(u.type, 'aurelia')?.speed ?? 5.5;
      const enemySpeed = threat.enemy.speed ?? UNITS[threat.enemy.type]?.speed ?? 4.5;
      if (enemySpeed > ownSpeed + 0.5) continue;

      const strafePt = computeHoverStrafePoint(u, threat.enemy, { pathfinder: sim.pathfinder });
      st.kitingCooldowns.set(u.id, now + 2.2);
      sim.issueMove?.([u.id], strafePt.x, strafePt.z, { attackMove: false });
      actions.push(`aurelia:hover_strafe:${u.id}`);
    }
  }
}

function routeRustbornScrapPickups(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  now: number,
  actions: string[]
): void {
  const { sim, myUnits, fog } = ctx;
  const crates = sim.scrapCrates;
  if (!Array.isArray(crates) || crates.length === 0) return;

  const eligibleCollectors = myUnits.filter(
    (u) =>
      !u.flying &&
      isAvailableCombat(u, retreating) &&
      u.hasRelicId == null &&
      (u.state === 'IDLE' || u.state === 'ATTACK_MOVE' || !u.state) &&
      (st.scrapRouteCooldowns.get(u.id) ?? 0) <= now &&
      !((u.scrapTier ?? 0) >= 2 && u.hp >= u.maxHp * 0.85)
  );
  const claimed = new Set<number>();

  for (const crate of crates) {
    if (!crate) continue;
    if (fog?.isWorldVisible && !fog.isWorldVisible(crate.x, crate.z)) continue;
    let pick: AIUnitState | null = null;
    let minD = 12.0;
    for (const u of eligibleCollectors) {
      if (claimed.has(u.id)) continue;
      const d = dist(u.x, u.z, crate.x, crate.z);
      if (d < minD) {
        minD = d;
        pick = u;
      }
    }
    if (pick) {
      claimed.add(pick.id);
      st.scrapRouteCooldowns.set(pick.id, now + 3.0);
      sim.issueMove?.([pick.id], crate.x, crate.z, { attackMove: false });
      actions.push(`rustborn:scrap_pickup:${pick.id}`);
    }
  }
}

function runRustbornTactics(
  ctx: FactionTacticsContext,
  st: FactionTacticsState,
  retreating: Pick<ReadonlySet<number>, 'has'>,
  now: number,
  actions: string[]
): void {
  const { sim, team, myBuildings, myUnits, visibleUnits, perceptionSnap, influenceMap, home } = ctx;

  // 1. Scrap Crate pickup routing (< 12u to live-visible scrapCrates)
  routeRustbornScrapPickups(ctx, st, retreating, now, actions);

  // 2. Nomadic migration: pack factory/droidbay instead of selling
  if (ctx.nomadicMigrating) {
    const packed = packRustbornFacilitiesForMigration(sim, team, myBuildings);
    for (let i = 0; i < packed.length; i++) {
      actions.push(`rustborn:nomadic_pack:${packed[i]}`);
    }
  }

  // 3. Emergency evacuation: pack factory/droidbay < 30% HP under heavy threat when retreat room exists
  for (let i = 0; i < myBuildings.length; i++) {
    const b = myBuildings[i];
    if (!RUSTBORN_PACKABLE.has(b.type) || b.packing || (b.buildProgress ?? 1.0) < 1.0) continue;
    if (b.hp <= 0 || b.hp / Math.max(1, b.maxHp) >= 0.3) continue;
    const nearThreat = findNearestEnemy(b.x, b.z, visibleUnits, 16.0);
    if (!nearThreat && !perceptionSnap?.underAttack) continue;
    const safeRoom = influenceMap?.findSafestTile?.(b.x, b.z, 8, 28);
    const hasSafeRoom = safeRoom
      ? safeRoom.threat <= 5.0
      : dist(b.x, b.z, home.x, home.z) > 6.0 || visibleUnits.length > 0;
    if (hasSafeRoom && sim.executeNetCommand?.(team, 'packFacility', { buildingId: b.id })) {
      st.convoyPackReadyAt = now + 20.0;
      actions.push(`rustborn:evac_pack:${b.id}`);
    }
  }

  // 4. Aggressive Mobile Convoy: manage packed trailers (move -> deployTrailer) & pack spare 2nd factory
  const packedTrailers = myUnits.filter(
    (u) => u.hp > 0 && u.type === 'mcv' && u.packedBuildingType != null && RUSTBORN_PACKABLE.has(u.packedBuildingType)
  );
  const stageDest = computeRustbornForwardStagePoint({
    home,
    perceptionSnap,
    influenceMap,
    nomadicMigrationTarget: ctx.nomadicMigrationTarget,
  });

  for (let i = 0; i < packedTrailers.length; i++) {
    const trailer = packedTrailers[i];
    const distToStage = dist(trailer.x, trailer.z, stageDest.x, stageDest.z);
    const nearEnemy = findNearestEnemy(trailer.x, trailer.z, visibleUnits, 13.0);
    const localThreat = influenceMap?.sample?.('threat', trailer.x, trailer.z) ?? 0;

    if (distToStage <= 10.0 && !nearEnemy && localThreat <= 4.0) {
      if (sim.executeNetCommand?.(team, 'deployTrailer', { unitIds: [trailer.id] })) {
        actions.push(`rustborn:deploy_trailer:${trailer.id}`);
      }
    } else if ((st.convoyMoveCooldowns.get(trailer.id) ?? 0) <= now) {
      st.convoyMoveCooldowns.set(trailer.id, now + 3.0);
      sim.issueMove?.([trailer.id], stageDest.x, stageDest.z, { attackMove: false });
      actions.push(`rustborn:move_trailer:${trailer.id}`);
    }
  }

  const anyPacking = myBuildings.some((b) => b.packing);
  if (!perceptionSnap?.underAttack && !anyPacking && packedTrailers.length === 0 && st.convoyPackReadyAt <= now) {
    const completedFactories = myBuildings.filter((b) => b.type === 'factory' && isCompletedOnline(b) && !b.packing);
    if (completedFactories.length >= 2) {
      const alreadyHasForward = completedFactories.some((f) => dist(f.x, f.z, home.x, home.z) >= 18.0);
      if (!alreadyHasForward) {
        // Pack the spare factory closest to the forward staging direction
        const spare = [...completedFactories].sort(
          (a, b) => dist(a.x, a.z, stageDest.x, stageDest.z) - dist(b.x, b.z, stageDest.x, stageDest.z)
        )[0];
        if (spare && sim.executeNetCommand?.(team, 'packFacility', { buildingId: spare.id })) {
          st.convoyPackReadyAt = now + 45.0;
          actions.push(`rustborn:forward_pack:${spare.id}`);
        }
      }
    }
  }

  // 5. rustborn_scrap_fortress T1 spawn helper: park 1 idle towrig within 8 tiles of factory if no extractor nearby
  const hasScrapFortress =
    ctx.hasScrapFortressDoctrine ?? Boolean(sim.strategy?.getDoctrineBonuses?.(team)?.spawnScrapTier1);
  if (hasScrapFortress) {
    const auraR = 8 * TILE_SIZE;
    const factories = myBuildings.filter((b) => b.type === 'factory' && isCompletedOnline(b));
    const extractors = myBuildings.filter((b) => b.type === 'extractor' && isCompletedOnline(b));
    const towRigs = myUnits.filter((u) => u.type === 'towrig' && u.hp > 0);
    const idleRigs = towRigs.filter(
      (u) => u.towingTargetId == null && (u.state === 'IDLE' || !u.state) && !retreating.has(u.id)
    );

    if (idleRigs.length > 0) {
      for (let fi = 0; fi < factories.length; fi++) {
        const fac = factories[fi];
        const hasNearExtractor = extractors.some((ex) => dist(ex.x, ex.z, fac.x, fac.z) <= auraR);
        const hasNearRig = towRigs.some((rig) => dist(rig.x, rig.z, fac.x, fac.z) <= auraR);
        if (hasNearExtractor || hasNearRig) continue;

        const rig = idleRigs.shift();
        if (!rig) break;
        const px = clamp(fac.x + 4.5, 4, WORLD_SIZE - 4);
        const pz = clamp(fac.z + 4.5, 4, WORLD_SIZE - 4);
        sim.issueMove?.([rig.id], px, pz, { attackMove: false });
        actions.push(`rustborn:scrap_fortress_park:${rig.id}->${fac.id}`);
      }
    }
  }
}

/**
 * Executes faction-specific tactical micro and active commands for the given team.
 */
export function executeFactionTactics(ctx: FactionTacticsContext): FactionTacticsResult {
  const factionId = ctx.teamState.faction || ctx.teamState.factionId || 'ironbloom';
  const st = ctx.state ?? createFactionTacticsState();
  const retreating = ctx.retreatingUnitIds ?? new Set<number>();
  const reserved = ctx.reservedUnitIds ?? new Set<number>();
  const now = ctx.sim.time ?? 0;
  const actions: string[] = [];

  if (factionId === 'ironbloom') {
    runIronbloomTactics(ctx, st, retreating, reserved, now, actions);
  } else if (factionId === 'glassbone') {
    runGlassboneTactics(ctx, st, retreating, reserved, now, actions);
  } else if (factionId === 'chitin') {
    runChitinTactics(ctx, st, retreating, now, actions);
  } else if (factionId === 'aurelia') {
    runAureliaTactics(ctx, st, retreating, now, actions);
  } else if (factionId === 'rustborn') {
    runRustbornTactics(ctx, st, retreating, now, actions);
  }

  return { factionId, actionsIssued: actions };
}
