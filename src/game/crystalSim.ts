/**
 * Dual-Layer Vitrix Crystal Simulation:
 * - Underground root veins (roots, 0..1)
 * - Surface crystals (amount, 0..100; variant, 0=none, 1=viridian, 2=voltaic)
 * - Moisture acceleration (2.2x), 18s Seep Mother Node spore regrowth pulses
 * - Radiation DPS on unshielded units standing on dense crystal tiles
 * - Voltaic chain-reaction detonations
 * - GPU-ready rootTexData (RGBA8) and instanced Float32Array (8 floats/crystal)
 */

import { spendRepairAlloy } from './sim/repairCost.js';
import { popupText, type SimTextDescriptor } from './simTextKeys.js';
import { TILE_SIZE, MAP_SIZE, clamp, lerp } from '../engine/math.js';
import { CRYSTAL_CONFIG, FACTIONS, REPAIR_CONFIG } from './config.js';
import { BIOME, getSpawnZoneBounds } from './mapGen.js';
import type { BuildingState, NetCrystalSnapshot, SimulationLike, TeamState, UnitState } from './types.js';
import { applyRadialBlastDamage, isTileInSpawnBounds } from './worldSystemHelpers.js';
import { TextureChanges } from './sim/textureChanges.js';
import { CRYSTAL_INSTANCE_STRIDE, MAX_CRYSTAL_INSTANCES, createCrystalStream } from './sim/crystalInstances.js';

export const CRYSTAL_NONE = 0;
export const CRYSTAL_VIRIDIAN = 1;
export const CRYSTAL_VOLTAIC = 2;
export const CRYSTAL_STARFIRE = 3;
export const STARFIRE_VALUE = 24;

export interface CrystalConfigExtended {
  starfireValue?: number;
  starfireRadDps?: number;
}

export interface CrystalSeepNode {
  tx: number;
  tz: number;
  variant: number;
  reserve?: number;
  maxReserve?: number;
  starter?: boolean;
}

export interface CrystalMapLike {
  inBounds: (tx: number, tz: number) => boolean;
  walkGrid: Uint8Array;
  biomes: Uint8Array;
  moisture: Float32Array;
  initialCrystals: Array<{ tx: number; tz: number; amount: number; variant?: number }>;
  seepNodes: CrystalSeepNode[];
  spawns?: Array<{ tx: number; tz: number }>;
  salvageNodes?: Array<{ tx: number; tz: number }>;
  getHeightAtWorld: (wx: number, wz: number) => number;
  tileToWorld: (tx: number, tz: number) => { x: number; z: number };
  worldToTile: (wx: number, wz: number) => { tx: number; tz: number };
}

export interface CrystalSimLike extends Omit<SimulationLike, 'map'> {
  map?: CrystalMapLike;
  crystalSim?: CrystalSim;
  crystalObstructGrid?: Uint8Array | null;
  pathfinder?: {
    buildingGrid?: Uint8Array | null;
    propGrid?: Uint8Array | null;
  } | null;
  ionStormActive?: boolean;
  acidSurgeActive?: boolean;
  disasters?: (NonNullable<SimulationLike['disasters']> & { ionStormActive?: boolean }) | null;
  localTeam?: number;
  teams?: TeamState[];
  units?: UnitState[];
  buildings?: BuildingState[];
  effects?: Array<Record<string, unknown>>;
  lights?: Array<Record<string, unknown>>;
  popups?: Array<Record<string, unknown>>;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  damageBuilding?: (building: BuildingState, dmg: number, source: unknown) => void;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  pushAlert?: (kind: string, message: string, x: number, z: number, team: number, desc?: SimTextDescriptor) => void;
}

export function getCrystalUnitValue(variant: number): number {
  const cfg = CRYSTAL_CONFIG as typeof CRYSTAL_CONFIG & CrystalConfigExtended;
  if (variant === CRYSTAL_STARFIRE) return cfg.starfireValue ?? STARFIRE_VALUE;
  if (variant === CRYSTAL_VOLTAIC) return CRYSTAL_CONFIG.voltaicValue;
  if (variant === CRYSTAL_VIRIDIAN) return CRYSTAL_CONFIG.viridianValue;
  return 0;
}

export function getCrystalMaxAmount(variant: number): number {
  if (variant === CRYSTAL_VIRIDIAN) return CRYSTAL_CONFIG.viridianMaxAmount;
  return CRYSTAL_CONFIG.maxAmount;
}

export function normalizeNomadicCrystalAmount(amount: number, variant: number): number {
  if (variant === CRYSTAL_VIRIDIAN) {
    return (amount * CRYSTAL_CONFIG.maxAmount) / CRYSTAL_CONFIG.viridianMaxAmount;
  }
  return amount;
}

export { CRYSTAL_INSTANCE_STRIDE, MAX_CRYSTAL_INSTANCES };

const DIRS_8: ReadonlyArray<readonly [number, number, number]> = [
  [-1, 0, 1.0],
  [1, 0, 1.0],
  [0, -1, 1.0],
  [0, 1, 1.0],
  [-1, -1, 0.7],
  [1, -1, 0.7],
  [-1, 1, 0.7],
  [1, 1, 0.7],
];

function tileHash(tx: number, tz: number, salt = 0): number {
  let n = Math.imul(tx + 17, 374761393) + Math.imul(tz + 31, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function getMoistureFactor(m: number): number {
  if (m <= 0.15) return 1.0;
  if (m >= 0.5) return CRYSTAL_CONFIG.moistureBoost;
  return lerp(1.0, CRYSTAL_CONFIG.moistureBoost, (m - 0.15) / 0.35);
}

function forEachSeepNeighborhoodTile(
  map: CrystalMapLike,
  node: { tx: number; tz: number },
  gridRadius: number,
  maxDist: number,
  cb: (idx: number, dist: number, tx: number, tz: number) => void
): void {
  for (let dz = -gridRadius; dz <= gridRadius; dz++) {
    for (let dx = -gridRadius; dx <= gridRadius; dx++) {
      const tx = node.tx + dx;
      const tz = node.tz + dz;
      if (!map.inBounds(tx, tz)) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist) continue;
      cb(tz * MAP_SIZE + tx, dist, tx, tz);
    }
  }
}

function applyCrystalBlastDamage(
  sim: CrystalSimLike,
  wx: number,
  wz: number,
  radius: number,
  baseDamage: number,
  unitFalloffSlope: number
): void {
  const units = Array.isArray(sim.units)
    ? sim.units.filter((u) => u && u.hp > 0 && !sim.strategy?.getDoctrineBonuses?.(u.team)?.voltaicImmune)
    : undefined;
  applyRadialBlastDamage(
    {
      units,
      buildings: sim.buildings,
      damageUnit: sim.damageUnit ? (u, dmg, source, meta) => sim.damageUnit!(u, dmg, source, meta) : undefined,
      damageBuilding: sim.damageBuilding ? (b, dmg, source) => sim.damageBuilding!(b, dmg, source) : undefined,
    },
    wx,
    wz,
    radius,
    baseDamage,
    {
      unitFalloffSlope,
      buildingRadiusPad: () => 1.5,
      buildingFalloffSlope: 0.5,
      buildingDamageMult: 0.75,
      unitMeta: { isCrystalBlast: true },
    }
  );
}

// A bit per tile in row-major order, including underground-only roots. Until
// publication, retain the previous bits as well so removals clear the texture.
// The index is derived scratch data and never enters saves or replay keyframes.
interface CrystalIndex {
  rootChanges: TextureChanges;
  surface: number[];
  tiles: Uint32Array;
  amounts: Uint32Array;
  rootPairs: Float64Array;
  loose: Uint32Array;
}

const crystalIndices = new WeakMap<CrystalSim, CrystalIndex>();

export interface PublishedCrystalTiles {
  tiles: Int32Array;
  rows: Uint16Array;
  dirty: boolean;
}

function crystalIndex(cs: CrystalSim): CrystalIndex {
  let index = crystalIndices.get(cs);
  if (
    !index ||
    index.rootChanges.pixels !== cs.rootTexData ||
    index.amounts.buffer !== cs.amount.buffer ||
    index.rootPairs.buffer !== cs.roots.buffer ||
    index.loose.buffer !== cs.loose.buffer
  ) {
    // Replay restores clone the simulation and reuse the live root texture.
    // The first publication must also clear any colors from the old timeline.
    index = {
      rootChanges: new TextureChanges(cs.rootTexData),
      surface: [],
      tiles: new Uint32Array(Math.ceil(cs.amount.length / 32)).fill(0xffffffff),
      amounts: new Uint32Array(cs.amount.buffer),
      // A zero Float64 word can only contain two zero Float32 roots
      // (including signed zero). Use this view for rejection alone.
      rootPairs: new Float64Array(cs.roots.buffer),
      loose: new Uint32Array(cs.loose.buffer),
    };
    crystalIndices.set(cs, index);
  }
  return index;
}

function indexCrystalTiles(cs: CrystalSim): Uint32Array {
  // Host-side edits can come from many systems. Check two groups of four
  // adjacent cells per pass. Each MAP_SIZE² layer is a multiple of eight.
  const { amounts, rootPairs, loose, tiles } = crystalIndex(cs);
  for (let i = 0; i < loose.length; i += 2) {
    const a = i * 2;
    const r = i * 4;
    if (loose[i] | amounts[a] | amounts[a + 1] || rootPairs[a] !== 0 || rootPairs[a + 1] !== 0) {
      tiles[r >>> 5] |= 0x0f << (r & 31);
    }
    if (loose[i + 1] | amounts[a + 2] | amounts[a + 3] || rootPairs[a + 2] !== 0 || rootPairs[a + 3] !== 0) {
      tiles[r >>> 5] |= 0xf0 << (r & 31);
    }
  }
  return tiles;
}

/**
 * Snapshot live sources before the first sprout, including unpublished edits.
 * The map has a multiple of 16 cells. Reject empty blocks with eight packed
 * reads, then append occupied tile indices in the original scan order.
 */
function captureCrystalSurface(amount: Uint16Array, pairs: Uint32Array, surface: number[]): number {
  let count = 0;
  for (let i = 0; i < pairs.length; i += 8) {
    const first = pairs[i] | pairs[i + 1] | pairs[i + 2] | pairs[i + 3];
    const second = pairs[i + 4] | pairs[i + 5] | pairs[i + 6] | pairs[i + 7];
    if (!(first | second)) continue;
    for (let idx = i * 2; idx < i * 2 + 16; idx++) {
      if (amount[idx]) surface[count++] = idx;
    }
  }
  return count;
}

export class CrystalSim {
  map: CrystalMapLike;
  rng: unknown;
  roots: Float32Array;
  amount: Uint16Array;
  /** Loose cargo can rest on paving, but never germinates or spreads. */
  loose: Uint8Array;
  variant: Uint8Array;
  amountFrac: Float32Array;
  growthScale: Float32Array;
  phase: Float32Array;
  yaw: Float32Array;
  rootVariant: Uint8Array;
  spreadAccum: number;
  seepTimer: number;
  totalHarvested: number;
  voltaicSpreadMult: number;
  hyperBloomMult: number;
  version: number;
  renderVersion: number;
  _dirty: boolean;
  _simTick: number;
  _spreadAccum: number;
  _lastBuildingGrid: Uint8Array | null;
  _lastObstructGrid: Uint8Array | null;
  corrosionAlertCooldown: number;
  rootTexData: Uint8Array;
  _instanceBuffer: Float32Array;
  instanceCount: number;
  instanceData: Float32Array;
  seepReserves: number[];
  fieldMask: Uint8Array;
  activeCrystalTiles: Int32Array;
  activeCrystalCount: number;
  _rowActiveCounts: Uint16Array;
  _crystalWorldX: Float32Array;
  _crystalWorldY: Float32Array;
  _crystalWorldZ: Float32Array;
  _netPackCache?: { version: number; tiles: number[][] } | null;
  _lastAppliedNetRef?: NetCrystalSnapshot | null;

  constructor(map: CrystalMapLike, rng?: unknown) {
    this.map = map;
    this.rng = rng;
    const N = MAP_SIZE * MAP_SIZE;

    this.roots = new Float32Array(N);
    this.amount = new Uint16Array(N);
    this.loose = new Uint8Array(N);
    this.variant = new Uint8Array(N);
    this.amountFrac = new Float32Array(N);
    this.growthScale = new Float32Array(N);
    this.phase = new Float32Array(N);
    this.yaw = new Float32Array(N);
    this.rootVariant = new Uint8Array(N);

    this.spreadAccum = 0;
    this.seepTimer = 0;
    this.totalHarvested = 0;
    this.voltaicSpreadMult = 1.0;
    this.hyperBloomMult = 1.0;
    this.version = 0;
    this.renderVersion = 0;
    this._dirty = false;
    this._simTick = 0;
    this._spreadAccum = 0;
    this._lastBuildingGrid = null;
    this._lastObstructGrid = null;
    this.corrosionAlertCooldown = 0;

    this.rootTexData = new Uint8Array(N * 4);
    this._instanceBuffer = createCrystalStream();
    this.instanceCount = 0;
    this.instanceData = this._instanceBuffer.subarray(0, 0);
    this.activeCrystalTiles = new Int32Array(this._instanceBuffer.length / CRYSTAL_INSTANCE_STRIDE);
    this.activeCrystalCount = 0;
    this._rowActiveCounts = new Uint16Array(MAP_SIZE);
    this._crystalWorldX = new Float32Array(N);
    this._crystalWorldY = new Float32Array(N);
    this._crystalWorldZ = new Float32Array(N);
    this._crystalWorldX.fill(NaN);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        // Moisture is baked during map generation. Only the two root channels change in play.
        this.rootTexData[idx * 4 + 2] = clamp(Math.round((map.moisture[idx] || 0) * 255), 0, 255);
        this.rootTexData[idx * 4 + 3] = 255;
        this.phase[idx] = tileHash(tx, tz, 11);
        this.yaw[idx] = tileHash(tx, tz, 29) * Math.PI * 2;
      }
    }

    // Seed initial crystals and roots
    for (const c of map.initialCrystals) {
      if (!map.inBounds(c.tx, c.tz)) continue;
      const idx = c.tz * MAP_SIZE + c.tx;
      const v = c.variant || CRYSTAL_VIRIDIAN;
      this.amount[idx] = clamp(Math.round(c.amount), 1, getCrystalMaxAmount(v));
      this.variant[idx] = v;
      this.rootVariant[idx] = v;
      this.roots[idx] = 0.85;
      this.growthScale[idx] = 1.0;
    }

    // Seed roots around seep nodes & track finite Seep Mother Node reserves
    this.seepReserves = [];
    for (let ni = 0; ni < map.seepNodes.length; ni++) {
      const node = map.seepNodes[ni];
      if (node.reserve === undefined) {
        node.reserve = node.starter ? 0 : 850;
      }
      if (node.maxReserve === undefined) {
        node.maxReserve = node.reserve;
      }
      this.seepReserves[ni] = node.reserve;
      forEachSeepNeighborhoodTile(map, node, 3, 3.2, (idx, dist) => {
        const biome = map.biomes[idx];
        if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return;
        this.roots[idx] = Math.max(this.roots[idx], clamp(0.8 - dist * 0.18, 0.2, 0.95));
        if (!this.rootVariant[idx]) this.rootVariant[idx] = node.variant;
      });
    }

    // Bound organic crystal spread strictly to finite Vitrix fields around seep nodes & initial tiles
    this.fieldMask = new Uint8Array(N);
    if (map.seepNodes.length > 0) {
      const markDisc = (cx: number, cz: number, radius: number) => {
        const rCeil = Math.ceil(radius);
        const r2 = radius * radius;
        for (let dz = -rCeil; dz <= rCeil; dz++) {
          const tz = cz + dz;
          if (tz < 0 || tz >= MAP_SIZE) continue;
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            if (dx * dx + dz * dz > r2) continue;
            const tx = cx + dx;
            if (tx < 0 || tx >= MAP_SIZE) continue;
            this.fieldMask[tz * MAP_SIZE + tx] = 1;
          }
        }
      };
      for (const node of map.seepNodes) {
        markDisc(node.tx, node.tz, 4.2);
      }
      for (const c of map.initialCrystals) {
        if (map.inBounds(c.tx, c.tz)) {
          this.fieldMask[c.tz * MAP_SIZE + c.tx] = 1;
        }
      }
    } else {
      this.fieldMask.fill(1);
    }

    this.rebuildRenderData();
  }

  canTileGrowCrystal(
    tx: number,
    tz: number,
    buildingGrid: Uint8Array | null = null,
    propGrid: Uint8Array | null = null,
    ignoreFieldMask = false
  ): boolean {
    if (!this.map.inBounds(tx, tz)) return false;
    const idx = tz * MAP_SIZE + tx;
    if (!ignoreFieldMask && this.fieldMask && this.map.seepNodes.length > 0 && this.fieldMask[idx] === 0) {
      return false;
    }
    if (this.loose[idx] || this.map.walkGrid[idx] !== 1) return false;
    const biome = this.map.biomes[idx];
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (buildingGrid && buildingGrid[idx]) return false;
    if (propGrid && propGrid[idx]) return false;
    return true;
  }

  /**
   * Harvest up to `wantAmount` crystal units from tile (tx, tz).
   * Returns { harvested, variant, value }.
   */
  harvestTile(tx: number, tz: number, wantAmount: number): { harvested: number; variant: number; value: number } {
    if (!this.map.inBounds(tx, tz) || wantAmount <= 0) {
      return { harvested: 0, variant: CRYSTAL_NONE, value: 0 };
    }
    const idx = tz * MAP_SIZE + tx;
    const avail = this.amount[idx];
    if (avail <= 0 || this.variant[idx] === CRYSTAL_NONE) {
      return { harvested: 0, variant: CRYSTAL_NONE, value: 0 };
    }

    const v = this.variant[idx];
    const harvested = Math.min(avail, Math.floor(wantAmount));
    if (harvested <= 0) {
      return { harvested: 0, variant: v, value: 0 };
    }

    this.amount[idx] = avail - harvested;
    this.totalHarvested += harvested;
    this._dirty = true;

    if (this.amount[idx] <= 0) {
      this.loose[idx] = 0;
      this.amount[idx] = 0;
      this.amountFrac[idx] = 0;
      this.variant[idx] = CRYSTAL_NONE;
      this.growthScale[idx] = 0;
      // Leave residual underground root vein so seep pulses can regrow
      this.roots[idx] = Math.min(this.roots[idx], 0.3);
    }

    const unitValue = getCrystalUnitValue(v);
    return {
      harvested,
      variant: v,
      value: harvested * unitValue,
    };
  }

  invalidateWorldHeights(minTx?: number, maxTx?: number, minTz?: number, maxTz?: number): void {
    this._lastAppliedNetRef = null;
    if (minTx === undefined || maxTx === undefined || minTz === undefined || maxTz === undefined) {
      this._crystalWorldY.fill(NaN);
      return;
    }
    const x0 = Math.max(0, minTx);
    const x1 = Math.min(MAP_SIZE - 1, maxTx);
    const z0 = Math.max(0, minTz);
    const z1 = Math.min(MAP_SIZE - 1, maxTz);
    for (let tz = z0; tz <= z1; tz++) {
      const row = tz * MAP_SIZE;
      for (let tx = x0; tx <= x1; tx++) {
        this._crystalWorldY[row + tx] = NaN;
      }
    }
  }

  private _ensureTileCrystalWorldPos(idx: number, tx: number, tz: number): void {
    let wx = this._crystalWorldX[idx];
    if (Number.isNaN(wx)) {
      const jitterX = (tileHash(tx, tz, 53) - 0.5) * 0.5;
      const jitterZ = (tileHash(tx, tz, 71) - 0.5) * 0.5;
      wx = (tx + 0.5) * TILE_SIZE + jitterX;
      const wz = (tz + 0.5) * TILE_SIZE + jitterZ;
      this._crystalWorldX[idx] = wx;
      this._crystalWorldZ[idx] = wz;
      // Read the height at the rounded position, as after a terrain change below: a replay keyframe
      // drops these caches, and the height must come out the same whichever way it is filled in.
      this._crystalWorldY[idx] = this.map.getHeightAtWorld(this._crystalWorldX[idx], this._crystalWorldZ[idx]);
    } else if (Number.isNaN(this._crystalWorldY[idx])) {
      this._crystalWorldY[idx] = this.map.getHeightAtWorld(wx, this._crystalWorldZ[idx]);
    }
  }

  getTileCrystalWorldPos(tx: number, tz: number): { x: number; y: number; z: number } {
    const idx = tz * MAP_SIZE + tx;
    this._ensureTileCrystalWorldPos(idx, tx, tz);
    return { x: this._crystalWorldX[idx], y: this._crystalWorldY[idx], z: this._crystalWorldZ[idx] };
  }

  getTileValue(tx: number, tz: number): number {
    if (!this.map.inBounds(tx, tz)) return 0;
    const idx = tz * MAP_SIZE + tx;
    if (this.amount[idx] <= 0) return 0;
    return getCrystalUnitValue(this.variant[idx]);
  }

  private _seedStarfireField(params: {
    centerTx: number;
    centerTz: number;
    innerR: number;
    outerR: number;
    maskMinR: number;
    maskMaxR: number;
    sim: CrystalSimLike | null;
    markDirty: boolean;
    evaluateTile: (tx: number, tz: number, dist: number) => { root: number; amount: number } | null;
  }): number {
    if (!this.map) return 0;
    const { centerTx, centerTz, innerR, outerR, maskMinR, maskMaxR, sim, markDirty, evaluateTile } = params;
    const spawnBounds = (this.map.spawns || []).map((s) => getSpawnZoneBounds(s));
    const salvageNodes = this.map.salvageNodes || [];
    const buildingGrid = sim?.pathfinder?.buildingGrid || this._lastBuildingGrid || null;
    const obstructGrid = sim?.crystalObstructGrid || sim?.pathfinder?.propGrid || this._lastObstructGrid || null;

    const isBlockedZone = (tx: number, tz: number): boolean => {
      if (isTileInSpawnBounds(spawnBounds, tx, tz)) return true;
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) return true;
      }
      return false;
    };

    const rCeil = Math.ceil(Math.max(outerR, maskMaxR));
    let seeded = 0;
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      const tz = centerTz + dz;
      if (tz < 1 || tz >= MAP_SIZE - 1) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const tx = centerTx + dx;
        if (tx < 1 || tx >= MAP_SIZE - 1) continue;
        const dist = Math.hypot(dx, dz);
        if (dist < maskMinR || dist > maskMaxR) continue;
        const idx = tz * MAP_SIZE + tx;
        if (this.fieldMask) this.fieldMask[idx] = 1;
        if (dist < innerR || dist > outerR) continue;
        if (isBlockedZone(tx, tz)) continue;
        if (!this.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid, true)) continue;

        const spec = evaluateTile(tx, tz, dist);
        if (!spec) continue;
        this.roots[idx] = Math.max(this.roots[idx], spec.root);
        this.rootVariant[idx] = CRYSTAL_STARFIRE;
        this.variant[idx] = CRYSTAL_STARFIRE;
        this.amount[idx] = clamp(Math.max(this.amount[idx], spec.amount), 1, CRYSTAL_CONFIG.maxAmount);
        this.amountFrac[idx] = 0;
        this.growthScale[idx] = 0.38;
        seeded++;
      }
    }

    if (seeded > 0) {
      if (markDirty) this._dirty = true;
      this.rebuildRenderData();
    }
    return seeded;
  }

  /**
   * Seeds a high-yield Starfire Oasis Bloom around (cxTx, czTx) for Nomadic Protocol's
   * Migration Director, keeping an inner MCV deploy pocket clear and respecting spawns/relays.
   */
  seedStarfireOasisBloom(
    cxTx: number,
    czTx: number,
    opts: {
      radiusTiles?: number;
      clearInnerTiles?: number;
      minAmount?: number;
      maxAmount?: number;
      sim?: CrystalSimLike | null;
    } = {}
  ): number {
    const outerR = Math.max(2.5, opts.radiusTiles ?? 4.6);
    const innerR = Math.max(0, opts.clearInnerTiles ?? 1.4);
    const minAmt = clamp(Math.round(opts.minAmount ?? 78), 1, CRYSTAL_CONFIG.maxAmount);
    const maxAmt = clamp(Math.round(opts.maxAmount ?? 100), minAmt, CRYSTAL_CONFIG.maxAmount);

    return this._seedStarfireField({
      centerTx: Math.round(cxTx),
      centerTz: Math.round(czTx),
      innerR,
      outerR,
      maskMinR: innerR,
      maskMaxR: outerR,
      sim: opts.sim ?? null,
      markDirty: true,
      evaluateTile: (tx, tz, dist) => {
        const h = tileHash(tx, tz, 173);
        const denseZone = dist <= outerR * 0.72;
        if (denseZone ? h > 0.9 : h > 0.62) return null;
        return {
          root: denseZone ? 0.96 : 0.78,
          amount: Math.round(lerp(minAmt, maxAmt, tileHash(tx, tz, 211))),
        };
      },
    });
  }

  /**
   * Seeds dense Starfire Vitrix vents around an Orbital Crash crater rim
   * without blocking any player spawn zone or salvage relay pad.
   */
  seedStarfireRing(cxTx: number, czTx: number, radiusTiles = 6, sim: CrystalSimLike | null = null): number {
    const r = Math.max(2, Number(radiusTiles) || 6);
    const innerR = Math.max(1.5, r * 0.55);
    const rimOuterR = r + 1.4;
    const outerR = r + 2.6;

    return this._seedStarfireField({
      centerTx: Math.round(cxTx),
      centerTz: Math.round(czTx),
      innerR,
      outerR,
      maskMinR: 0,
      maskMaxR: outerR + 2.0,
      sim,
      markDirty: false,
      evaluateTile: (tx, tz, dist) => {
        const h = tileHash(tx, tz, 97);
        const inDenseRim = dist <= rimOuterR;
        if (inDenseRim ? h > 0.88 : h > 0.45) return null;
        return {
          root: inDenseRim ? 0.95 : 0.72,
          amount: inDenseRim
            ? Math.round(68 + tileHash(tx, tz, 131) * 28)
            : Math.round(36 + tileHash(tx, tz, 131) * 28),
        };
      },
    });
  }

  getTotalCrystalAmount(): number {
    let total = 0;
    if (this.activeCrystalTiles && !this._dirty) {
      for (let i = 0; i < this.activeCrystalCount; i++) {
        total += this.amount[this.activeCrystalTiles[i]];
      }
      return total;
    }
    for (let i = 0; i < this.amount.length; i++) total += this.amount[i];
    return total;
  }

  rebuildRenderData(): void {
    this._publishCrystalTiles(indexCrystalTiles(this));
  }

  /** The tile list and row counts of the last rebuild, which `updateCrystalSim` reads until the next. */
  capturePublishedTiles(): PublishedCrystalTiles {
    return {
      tiles: this.activeCrystalTiles.slice(0, this.activeCrystalCount),
      rows: this._rowActiveCounts.slice(),
      dirty: this._dirty,
    };
  }

  /**
   * Rebuild the render data of a restored replay keyframe without moving the simulation on. A
   * rebuild also refreshes the tile list and clears crystals and roots under paving. Continuous
   * play reads the values from before that until its own next rebuild, so put them back.
   */
  rebuildRestoredRenderData(published: PublishedCrystalTiles): void {
    const layers = [this.amount, this.amountFrac, this.variant, this.growthScale, this.roots, this.loose];
    const before = layers.map((layer) => layer.slice());
    this.rebuildRenderData();
    layers.forEach((layer, i) => layer.set(before[i]));
    while (this.activeCrystalTiles.length < published.tiles.length) this._growCrystalStreams();
    this.activeCrystalTiles.set(published.tiles);
    this.activeCrystalCount = published.tiles.length;
    this._rowActiveCounts.set(published.rows);
    this._dirty = published.dirty;
  }

  /** A harvest can change the instance sizes without changing any visible root bytes. */
  get rootTextureChanges(): Readonly<TextureChanges> | undefined {
    const changes = crystalIndices.get(this)?.rootChanges;
    return changes?.pixels === this.rootTexData ? changes : undefined;
  }

  private _growCrystalStreams(): void {
    const instances = createCrystalStream(this.activeCrystalTiles.length + 1);
    const indices = new Int32Array(instances.length / CRYSTAL_INSTANCE_STRIDE);
    instances.set(this._instanceBuffer);
    indices.set(this.activeCrystalTiles);
    this._instanceBuffer = instances;
    this.activeCrystalTiles = indices;
  }

  private _publishCrystalTiles(tiles: Uint32Array): void {
    this._lastAppliedNetRef = null;
    const width = MAP_SIZE;
    const { CONCRETE, ASPHALT } = BIOME;
    const roots = this.roots;
    const amount = this.amount;
    const variant = this.variant;
    const rootVariant = this.rootVariant;
    const growthScale = this.growthScale;
    const yawArr = this.yaw;
    const phaseArr = this.phase;
    const biomes = this.map.biomes;
    const rootTexData = this.rootTexData;
    let instBuf = this._instanceBuffer;
    let activeTiles = this.activeCrystalTiles;
    const rowCounts = this._rowActiveCounts;
    rowCounts.fill(0);
    const cwx = this._crystalWorldX;
    const cwy = this._crystalWorldY;
    const cwz = this._crystalWorldZ;
    let count = 0;
    let x0 = width,
      z0 = width,
      x1 = -1,
      z1 = -1;

    for (let word = 0; word < tiles.length; word++) {
      let occupied = 0;
      for (let bits = tiles[word]; bits; bits &= bits - 1) {
        const bit = bits & -bits;
        const idx = word * 32 + 31 - Math.clz32(bit);
        const amt = amount[idx];
        const texOff = idx << 2;
        if (!amt && this.loose[idx]) this.loose[idx] = 0;
        const biome = biomes[idx];
        const v = variant[idx];
        let red = 0,
          green = 0;
        if (amt || roots[idx] !== 0) {
          occupied |= bit;
          let root = roots[idx];
          if (biome === CONCRETE || biome === ASPHALT) {
            root = 0;
            roots[idx] = 0;
          }
          const rv = v || rootVariant[idx] || CRYSTAL_VIRIDIAN;
          // Blue holds moisture and alpha stays opaque. Starfire sets both root channels.
          const rootByte = root >= 1 ? 255 : root > 0 ? Math.round(root * 255) : 0;
          if (rv === CRYSTAL_VIRIDIAN || rv === CRYSTAL_STARFIRE) red = rootByte;
          if (rv === CRYSTAL_VOLTAIC || rv === CRYSTAL_STARFIRE) green = rootByte;
        }
        // Removed tiles also pass through here to clear the previous image.
        if (rootTexData[texOff] !== red || rootTexData[texOff + 1] !== green) {
          rootTexData[texOff] = red;
          rootTexData[texOff + 1] = green;
          const x = idx % width;
          const z = Math.floor(idx / width);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          z0 = Math.min(z0, z);
          z1 = z;
        }

        if (amt > 0 && v !== CRYSTAL_NONE && count < MAX_CRYSTAL_INSTANCES) {
          if (!this.loose[idx] && (biome === CONCRETE || biome === ASPHALT)) {
            amount[idx] = 0;
            this.amountFrac[idx] = 0;
            variant[idx] = CRYSTAL_NONE;
            growthScale[idx] = 0;
            continue;
          }
          const tz = Math.floor(idx / width);
          // Only first publication or terrain edits invalidate the cached position.
          if (Number.isNaN(cwx[idx]) || Number.isNaN(cwy[idx])) {
            this._ensureTileCrystalWorldPos(idx, idx % width, tz);
          }
          const wx = cwx[idx];
          const wy = cwy[idx];
          const wz = cwz[idx];

          // 4 visual growth stages mapped cleanly from 0..maxAmount for this variant
          const pct = clamp(amt / getCrystalMaxAmount(v), 0, 1);
          const stageScale =
            pct < 0.25
              ? 0.62 + (pct / 0.25) * 0.18
              : pct < 0.5
                ? 0.8 + ((pct - 0.25) / 0.25) * 0.16
                : pct < 0.75
                  ? 0.96 + ((pct - 0.5) / 0.25) * 0.16
                  : 1.12 + ((pct - 0.75) / 0.25) * 0.18;

          const ease = growthScale[idx] > 0 ? growthScale[idx] : 1.0;
          const scale = stageScale * ease;

          if (count === activeTiles.length) {
            this._growCrystalStreams();
            instBuf = this._instanceBuffer;
            activeTiles = this.activeCrystalTiles;
          }
          const out = count * CRYSTAL_INSTANCE_STRIDE;
          instBuf[out] = wx;
          instBuf[out + 1] = wy;
          instBuf[out + 2] = wz;
          instBuf[out + 3] = scale;
          instBuf[out + 4] = yawArr[idx];
          instBuf[out + 5] = phaseArr[idx];
          instBuf[out + 6] = v;
          instBuf[out + 7] = 2.0 + (idx % 250);
          activeTiles[count] = idx;
          rowCounts[tz]++;
          count++;
        }
      }
      tiles[word] = occupied;
    }

    crystalIndex(this).rootChanges.publish(x0, z0, x1, z1);
    this.activeCrystalCount = count;
    this.instanceCount = count;
    if (this.instanceData.buffer !== instBuf.buffer || this.instanceData.length !== count * CRYSTAL_INSTANCE_STRIDE) {
      this.instanceData = instBuf.subarray(0, count * CRYSTAL_INSTANCE_STRIDE);
    }
    this._dirty = false;
    this.version++;
    this.renderVersion++;
  }

  packNet(baseline?: number[][]): NetCrystalSnapshot {
    const seepReserves = (this.seepReserves || []).map((r) => Math.max(0, Math.round(r || 0)));
    if (this._netPackCache && this._netPackCache.version === this.version) {
      return {
        version: this.version,
        tiles: this._netPackCache.tiles,
        seepReserves,
      };
    }
    // Keep the immutable baseline until the first wire value changes. A
    // shallow copy then lets the delta writer skip every unchanged row.
    const previous = Array.isArray(baseline) ? baseline : undefined;
    let tiles: number[][] = previous ?? [];
    let count = 0;
    // Pack directly from the live arrays, including edits since publication.
    // A full snapshot needs only current cells. The renderer's index also
    // includes previous cells to erase, and packing must leave it intact.
    const { amounts, rootPairs } = crystalIndex(this);
    const { amount, roots, growthScale, variant, rootVariant, loose } = this;
    for (let i = 0; i < amounts.length; i += 4) {
      if (
        !(amounts[i] | amounts[i + 1] | amounts[i + 2] | amounts[i + 3]) &&
        rootPairs[i] === 0 &&
        rootPairs[i + 1] === 0 &&
        rootPairs[i + 2] === 0 &&
        rootPairs[i + 3] === 0
      )
        continue;
      for (let idx = i * 2; idx < i * 2 + 8; idx++) {
        const amt = amount[idx];
        if (amt === 0 && roots[idx] === 0) continue;
        const rootByte = clamp(Math.round(roots[idx] * 255), 0, 255);
        if (amt <= 0 && rootByte <= 0) continue;
        const v = amt > 0 ? variant[idx] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
        const rv = rootVariant[idx] || v;
        const growthByte = amt > 0 ? clamp(Math.round((growthScale[idx] || 0) * 255), 0, 255) : 0;
        const old = count < tiles.length ? tiles[count] : undefined;
        if (
          Array.isArray(old) &&
          old[0] === idx &&
          old[1] === amt &&
          old[2] === v &&
          // NaN must still produce a patch under the delta writer's strict equality.
          Number.isFinite(rootByte) &&
          Object.is(old[3], rootByte) &&
          old[4] === rv &&
          Object.is(old[5], growthByte) &&
          (loose[idx] ? old.length === 7 && old[6] === 1 : old.length === 6)
        ) {
          count++;
          continue;
        }
        if (tiles === previous) tiles = tiles.slice();
        const row = [idx, amt, v, rootByte, rv, growthByte];
        if (loose[idx]) row.push(1);
        tiles[count++] = row;
      }
    }
    // A deletion at the end can leave the entire surviving prefix intact.
    if (tiles.length > count) tiles = tiles.slice(0, count);
    this._netPackCache = { version: this.version, tiles };
    return {
      version: this.version,
      tiles,
      seepReserves,
    };
  }

  private _clearCrystalArrays(): void {
    this.amount.fill(0);
    this.loose.fill(0);
    this.variant.fill(0);
    this.growthScale.fill(0);
    this.amountFrac.fill(0);
    this.roots.fill(0);
    this.rootVariant.fill(0);
  }

  private _forEachValidTileRow(
    tiles: unknown[] | undefined,
    cb: (idx: number, amt: number, row: number[]) => void
  ): void {
    if (!Array.isArray(tiles)) return;
    const N = this.amount.length;
    for (let i = 0; i < tiles.length; i++) {
      const row: unknown = tiles[i];
      if (!Array.isArray(row)) continue;
      const idx = row[0];
      if (typeof idx !== 'number' || idx < 0 || idx >= N) continue;
      const rowVariant = Number(row[2]) || CRYSTAL_VIRIDIAN;
      const amt = clamp(Math.round(Number(row[1]) || 0), 0, getCrystalMaxAmount(rowVariant));
      cb(idx, amt, row as number[]);
    }
  }

  private _applySeepReserves(reserves: number[] | undefined, resetArray: boolean): void {
    if (!Array.isArray(reserves)) return;
    if (resetArray || !this.seepReserves) this.seepReserves = [];
    for (let i = 0; i < reserves.length; i++) {
      const r = Math.max(0, Number(reserves[i]) || 0);
      this.seepReserves[i] = r;
      if (Array.isArray(this.map?.seepNodes) && this.map.seepNodes[i]) {
        this.map.seepNodes[i].reserve = r;
      }
    }
  }

  applyNet(data: NetCrystalSnapshot | null | undefined): boolean {
    if (!data || !Array.isArray(data.tiles)) return false;
    if (!this._dirty && this._lastAppliedNetRef === data) return true;
    // The delta merger shares the immutable tile array when only metadata
    // changed. Local edits and terrain invalidation require a full refresh.
    if (!this._dirty && this._lastAppliedNetRef?.tiles === data.tiles) {
      this._applySeepReserves(data.seepReserves, false);
      this._lastAppliedNetRef = data;
      this.version++;
      return true;
    }

    this._clearCrystalArrays();
    // The packet already enumerates every incoming tile. Combining it with
    // the prior index also handles unsorted rows, duplicates and removals.
    const occupied = crystalIndex(this).tiles;
    this._forEachValidTileRow(data.tiles, (idx, amt, row) => {
      occupied[idx >>> 5] |= 1 << (idx & 31);
      const v = amt > 0 ? row[2] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
      const rootByte = clamp(Math.round(row[3] || 0), 0, 255);
      const rv = row[4] || v;
      const growthByte = clamp(Math.round(row[5] || 0), 0, 255);
      this.amount[idx] = amt;
      this.variant[idx] = v;
      this.roots[idx] = rootByte / 255;
      this.rootVariant[idx] = rv;
      this.growthScale[idx] = amt > 0 ? growthByte / 255 : 0;
      this.loose[idx] = amt && row[6] === 1 ? 1 : 0;
    });

    this._applySeepReserves(data.seepReserves, false);

    this._publishCrystalTiles(occupied);
    this._lastAppliedNetRef = data;
    return true;
  }

  serialize(): {
    tiles: number[][];
    seepReserves: number[];
    seepTimer: number;
    totalHarvested: number;
    voltaicSpreadMult: number;
    hyperBloomMult: number;
    corrosionAlertCooldown: number;
    simTick: number;
    spreadAccum: number;
    fieldMaskAll?: boolean;
    fieldMask?: number[];
  } {
    const tiles: number[][] = [];
    const N = this.amount.length;
    for (let idx = 0; idx < N; idx++) {
      const amt = this.amount[idx];
      const root = this.roots[idx];
      const frac = this.amountFrac[idx];
      const gs = this.growthScale[idx];
      if (amt <= 0 && root <= 0 && frac <= 0 && gs <= 0) continue;
      tiles.push([
        idx,
        amt,
        this.variant[idx],
        Math.round(root * 10000) / 10000,
        this.rootVariant[idx],
        frac,
        Math.round(gs * 10000) / 10000,
      ]);
      if (this.loose[idx]) tiles[tiles.length - 1].push(1);
    }
    const fieldMaskAll = !this.map.seepNodes || this.map.seepNodes.length === 0;
    const fieldMask: number[] | undefined = fieldMaskAll ? undefined : [];
    if (fieldMask) {
      for (let idx = 0; idx < N; idx++) {
        if (this.fieldMask[idx]) fieldMask.push(idx);
      }
    }
    return {
      tiles,
      seepReserves: (this.seepReserves || []).map((r) => Math.max(0, Number(r) || 0)),
      seepTimer: this.seepTimer,
      totalHarvested: this.totalHarvested,
      voltaicSpreadMult: this.voltaicSpreadMult,
      hyperBloomMult: this.hyperBloomMult,
      corrosionAlertCooldown: this.corrosionAlertCooldown,
      simTick: this._simTick,
      spreadAccum: this._spreadAccum,
      ...(fieldMaskAll ? { fieldMaskAll: true } : { fieldMask }),
    };
  }

  restore(
    data:
      | {
          tiles?: number[][];
          seepReserves?: number[];
          seepTimer?: number;
          totalHarvested?: number;
          voltaicSpreadMult?: number;
          hyperBloomMult?: number;
          corrosionAlertCooldown?: number;
          simTick?: number;
          spreadAccum?: number;
          fieldMaskAll?: boolean;
          fieldMask?: number[];
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    this._clearCrystalArrays();

    const N = this.amount.length;
    this._forEachValidTileRow(data.tiles, (idx, amt, row) => {
      this.amount[idx] = amt;
      this.variant[idx] = amt > 0 ? row[2] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
      this.roots[idx] = clamp(Number(row[3]) || 0, 0, 1);
      this.rootVariant[idx] = row[4] || this.variant[idx];
      this.amountFrac[idx] = Math.max(0, Number(row[5]) || 0);
      this.loose[idx] = amt && row[7] === 1 ? 1 : 0;
      this.growthScale[idx] = amt > 0 ? clamp(Number(row[6]) || 1.0, 0, 1) : 0;
    });

    if (data.fieldMaskAll) {
      this.fieldMask.fill(1);
    } else if (Array.isArray(data.fieldMask)) {
      this.fieldMask.fill(0);
      for (let i = 0; i < data.fieldMask.length; i++) {
        const idx = data.fieldMask[i];
        if (typeof idx === 'number' && idx >= 0 && idx < N) {
          this.fieldMask[idx] = 1;
        }
      }
    }

    this._applySeepReserves(data.seepReserves, true);

    this.seepTimer = typeof data.seepTimer === 'number' && Number.isFinite(data.seepTimer) ? data.seepTimer : 0;
    this.totalHarvested =
      typeof data.totalHarvested === 'number' && Number.isFinite(data.totalHarvested) ? data.totalHarvested : 0;
    this.voltaicSpreadMult =
      typeof data.voltaicSpreadMult === 'number' && Number.isFinite(data.voltaicSpreadMult)
        ? data.voltaicSpreadMult
        : 1.0;
    this.hyperBloomMult =
      typeof data.hyperBloomMult === 'number' && Number.isFinite(data.hyperBloomMult) ? data.hyperBloomMult : 1.0;
    this.corrosionAlertCooldown =
      typeof data.corrosionAlertCooldown === 'number' && Number.isFinite(data.corrosionAlertCooldown)
        ? data.corrosionAlertCooldown
        : 0;
    this._simTick = typeof data.simTick === 'number' && Number.isFinite(data.simTick) ? data.simTick : 0;
    this._spreadAccum =
      typeof data.spreadAccum === 'number' && Number.isFinite(data.spreadAccum) ? data.spreadAccum : 0;
    this._netPackCache = null;
    this._lastAppliedNetRef = null;
    this.rebuildRenderData();
    return true;
  }
}

export function createCrystalSim(map: CrystalMapLike, rng?: unknown): CrystalSim {
  return new CrystalSim(map, rng);
}

/**
 * Triggers Voltaic chain-reaction explosion starting at (tx, tz).
 * Also seeds a Viridian sprout on heavy blast if called on a Viridian tile.
 * Returns count of detonated Voltaic tiles.
 */
export function detonateCrystal(tx: number, tz: number, power = 1.0, sim?: CrystalSimLike | null): number {
  if (!sim || !sim.crystalSim || !sim.map) return 0;
  const cs = sim.crystalSim;
  const map = sim.map;
  if (!map.inBounds(tx, tz)) return 0;

  const startIdx = tz * MAP_SIZE + tx;
  if (cs.amount[startIdx] <= 0) return 0;

  // Heavy blast on Viridian or Starfire crystal seeds 1 small nearby sprout
  const obstructGrid = sim.crystalObstructGrid || (sim.pathfinder ? sim.pathfinder.propGrid || null : null);
  if (cs.variant[startIdx] === CRYSTAL_VIRIDIAN || cs.variant[startIdx] === CRYSTAL_STARFIRE) {
    const startVariant = cs.variant[startIdx];
    if (power >= 1.2) {
      const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid || null : null;
      for (const [dx, dz] of DIRS_8) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (!cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid, true)) continue;
        const nIdx = nz * MAP_SIZE + nx;
        if (cs.amount[nIdx] === 0) {
          cs.roots[nIdx] = Math.max(cs.roots[nIdx], 0.55);
          cs.amount[nIdx] = 10;
          cs.variant[nIdx] = startVariant;
          cs.rootVariant[nIdx] = startVariant;
          cs.growthScale[nIdx] = 0.4;
          break;
        }
      }
      cs.rebuildRenderData();
    }
    return 0;
  }

  if (cs.variant[startIdx] !== CRYSTAL_VOLTAIC) return 0;

  const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid || null : null;
  const queue: Array<[number, number]> = [[tx, tz]];
  const visited = new Set<number>([startIdx]);
  let detonatedCount = 0;
  const maxChain = 64;

  while (queue.length > 0 && detonatedCount < maxChain) {
    const [cx, cz] = queue.shift()!;
    const idx = cz * MAP_SIZE + cx;
    const amt = cs.amount[idx];
    if (amt <= 0 || cs.variant[idx] !== CRYSTAL_VOLTAIC) continue;

    cs.amount[idx] = 0;
    cs.amountFrac[idx] = 0;
    cs.variant[idx] = CRYSTAL_NONE;
    cs.growthScale[idx] = 0;
    cs.roots[idx] = 0.25;
    detonatedCount++;

    const { x: wx, z: wz } = map.tileToWorld(cx, cz);
    const wy = map.getHeightAtWorld(wx, wz);
    const radius = CRYSTAL_CONFIG.voltaicBlastRadius;
    const blastDamage = CRYSTAL_CONFIG.voltaicBlastDamage * power * clamp(0.65 + amt / 200, 0.7, 1.2);

    // AoE damage to units and buildings
    applyCrystalBlastDamage(sim, wx, wz, radius, blastDamage, 0.45);

    // Visual & lighting FX
    if (detonatedCount === 1 && typeof sim.pushAudioEvent === 'function') {
      sim.pushAudioEvent('voltaic_burst', { x: wx, z: wz, radius });
    }
    if (sim.effects) {
      sim.effects.push({
        type: 'voltaic_burst',
        x: wx,
        y: wy + 0.4,
        z: wz,
        radius,
        life: 0.65,
        maxLife: 0.65,
      });
      sim.effects.push({
        type: 'spore',
        x: wx,
        y: wy + 0.6,
        z: wz,
        variant: CRYSTAL_VOLTAIC,
        life: 1.1,
        maxLife: 1.1,
      });
    }
    if (sim.lights) {
      sim.lights.push({
        x: wx,
        y: wy + 1.8,
        z: wz,
        r: 0.25,
        g: 0.96,
        b: 1.0,
        intensity: 3.5,
        radius: 10.0,
        life: 0.14,
        maxLife: 0.14,
      });
    }

    // Chain to adjacent Voltaic tiles and scatter roots
    let seededOne = false;
    for (const [dx, dz] of DIRS_8) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (!map.inBounds(nx, nz)) continue;
      const nIdx = nz * MAP_SIZE + nx;
      if (cs.variant[nIdx] === CRYSTAL_VOLTAIC && cs.amount[nIdx] > 0 && !visited.has(nIdx)) {
        visited.add(nIdx);
        queue.push([nx, nz]);
      } else if (
        !seededOne &&
        cs.amount[nIdx] === 0 &&
        !visited.has(nIdx) &&
        cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid, true)
      ) {
        cs.roots[nIdx] = Math.max(cs.roots[nIdx], 0.5);
        cs.amount[nIdx] = 8;
        cs.variant[nIdx] = CRYSTAL_VIRIDIAN;
        cs.rootVariant[nIdx] = CRYSTAL_VIRIDIAN;
        cs.growthScale[nIdx] = 0.4;
        seededOne = true;
      }
    }
  }

  cs.rebuildRenderData();
  return detonatedCount;
}

/**
 * Chain-detonates Voltaic veins and explosively vaporizes all Vitrix crystals inside a world blast radius.
 * Returns total detonated/vaporized crystal tiles.
 */
export function detonateCrystalsInRadius(wx: number, wz: number, radius: number, sim?: CrystalSimLike | null): number {
  if (!sim || !sim.crystalSim || !sim.map || !Number.isFinite(radius) || radius <= 0) return 0;
  const cs = sim.crystalSim;
  const map = sim.map;
  const center = map.worldToTile(wx, wz);
  const tileR = Math.ceil(radius / TILE_SIZE);
  let totalDetonated = 0;

  // Pass 1: Chain-detonate any Voltaic veins touching the blast zone
  for (let dz = -tileR; dz <= tileR; dz++) {
    const tz = center.tz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    for (let dx = -tileR; dx <= tileR; dx++) {
      const tx = center.tx + dx;
      if (!map.inBounds(tx, tz)) continue;
      const w = map.tileToWorld(tx, tz);
      if (Math.hypot(w.x - wx, w.z - wz) > radius) continue;
      const idx = tz * MAP_SIZE + tx;
      if (cs.amount[idx] > 0 && cs.variant[idx] === CRYSTAL_VOLTAIC) {
        totalDetonated += detonateCrystal(tx, tz, 1.8, sim);
      }
    }
  }

  // Pass 2: Explosively vaporize remaining Viridian/Starfire crystals in the impact/blast basin
  const vaporR = radius * 0.88;
  const vaporTileR = Math.ceil(vaporR / TILE_SIZE);
  let fxEmitted = 0;
  let splashEmitted = 0;
  let audioSent = false;

  for (let dz = -vaporTileR; dz <= vaporTileR; dz++) {
    const tz = center.tz + dz;
    if (tz < 0 || tz >= MAP_SIZE) continue;
    for (let dx = -vaporTileR; dx <= vaporTileR; dx++) {
      const tx = center.tx + dx;
      if (!map.inBounds(tx, tz)) continue;
      const w = map.tileToWorld(tx, tz);
      if (Math.hypot(w.x - wx, w.z - wz) > vaporR) continue;
      const idx = tz * MAP_SIZE + tx;
      if (cs.amount[idx] <= 0 || cs.variant[idx] === CRYSTAL_NONE) continue;

      const prevVar = cs.variant[idx];
      cs.amount[idx] = 0;
      cs.amountFrac[idx] = 0;
      cs.variant[idx] = CRYSTAL_NONE;
      cs.growthScale[idx] = 0;
      cs.roots[idx] = 0.12;
      totalDetonated++;

      if (!audioSent && typeof sim.pushAudioEvent === 'function') {
        sim.pushAudioEvent('crystal_detonate', { x: w.x, z: w.z, radius: 5.5 });
        audioSent = true;
      }

      const wy = map.getHeightAtWorld(w.x, w.z);
      if (fxEmitted < 18 && (tx + tz) % 2 === 0) {
        fxEmitted++;
        if (typeof sim.pushEffect === 'function') {
          sim.pushEffect({
            type: 'explosion',
            blastProfile: 'crystal_vitrix',
            x: w.x,
            y: wy + 0.5,
            z: w.z,
            radius: 4.8,
            big: true,
            life: 0.75,
            maxLife: 0.75,
          });
          sim.pushEffect({
            type: 'spore',
            x: w.x,
            y: wy + 0.7,
            z: w.z,
            variant: prevVar,
            life: 1.15,
            maxLife: 1.15,
          });
        } else if (Array.isArray(sim.effects)) {
          sim.effects.push({
            type: 'explosion',
            blastProfile: 'crystal_vitrix',
            x: w.x,
            y: wy + 0.5,
            z: w.z,
            radius: 4.8,
            big: true,
            life: 0.75,
            maxLife: 0.75,
          });
          sim.effects.push({
            type: 'spore',
            x: w.x,
            y: wy + 0.7,
            z: w.z,
            variant: prevVar,
            life: 1.15,
            maxLife: 1.15,
          });
        }
        if (Array.isArray(sim.lights)) {
          sim.lights.push({
            x: w.x,
            y: wy + 2.2,
            z: w.z,
            r: 0.42,
            g: 1.0,
            b: 0.72,
            intensity: 4.2,
            radius: 12.0,
            life: 0.25,
            maxLife: 0.25,
          });
        }
      }

      if (splashEmitted < 10 && (tx * 3 + tz) % 3 === 0) {
        splashEmitted++;
        applyCrystalBlastDamage(sim, w.x, w.z, 4.5, 95, 0.5);
      }
    }
  }

  cs.rebuildRenderData();
  return totalDetonated;
}

/**
 * Updates crystal root spread, sprouting, seep pulses, growth easing,
 * radiation damage on unshielded units, and render data buffers.
 */
export function updateCrystalSim(sim: CrystalSimLike | null | undefined, dt: number): void {
  if (!sim || !sim.crystalSim || !sim.map || dt <= 0) return;
  const cs = sim.crystalSim;
  const map = sim.map;
  const buildingGrid = sim.pathfinder ? sim.pathfinder.buildingGrid || null : null;
  const obstructGrid = sim.crystalObstructGrid || (sim.pathfinder ? sim.pathfinder.propGrid || null : null);
  cs._lastBuildingGrid = buildingGrid;
  cs._lastObstructGrid = obstructGrid;

  // Always apply radiation / Chitin regen hazards at full 20 Hz
  applyEnvironmentalHazards(sim, dt);

  // Accumulate dt and throttle spread + GPU render buffer rebuilds to 4 Hz (every 5th tick)
  cs._simTick = (cs._simTick || 0) + 1;
  cs._spreadAccum = (cs._spreadAccum || 0) + dt;
  cs.seepTimer += dt;

  const shouldSpread = cs._simTick % 5 === 0 || cs._spreadAccum >= 0.249;
  const shouldSeep = cs.seepTimer >= CRYSTAL_CONFIG.seepPulseInterval;

  if (!shouldSpread && !shouldSeep) {
    if (cs._dirty) {
      cs.rebuildRenderData();
    }
    return;
  }

  let needsRebuild = Boolean(cs._dirty);

  if (shouldSpread) {
    const stepDt = cs._spreadAccum;
    cs._spreadAccum = 0;
    const suppressRegrowth = Boolean(sim.nomadic?.suppressCrystalRegrowth?.());

    // 1. Update elastic growth animation for newly sprouted crystals (0.1 -> 1.0 over 1.2s)
    const amount = cs.amount;
    const growthScale = cs.growthScale;
    const roots = cs.roots;
    const variant = cs.variant;
    const rootVariant = cs.rootVariant;
    const amountFrac = cs.amountFrac;
    const moisture = map.moisture;

    for (let k = 0; k < cs.activeCrystalCount; k++) {
      const i = cs.activeCrystalTiles[k];
      if (amount[i] > 0 && growthScale[i] < 1.0) {
        growthScale[i] = Math.min(1.0, growthScale[i] + stepDt / 1.2);
        needsRebuild = true;
      }
    }

    // 2. Underground root spread & crystal maturation
    const baseSpreadRate = 0.14 / (CRYSTAL_CONFIG.spreadInterval * 0.625); // ~0.14 root/sec baseline
    const baseMaturationRate = 0.9; // amount/sec
    const rowCounts = cs._rowActiveCounts;
    const { amounts, surface } = crystalIndex(cs);
    const sourceCount = captureCrystalSurface(amount, amounts, surface);
    for (let i = 0; i < sourceCount; i++) {
      const idx = surface[i];
      const tz = Math.floor(idx / MAP_SIZE);
      if (rowCounts[tz] === 0) continue;
      const tx = idx % MAP_SIZE;
      const amt = amount[idx];
      if ((obstructGrid && obstructGrid[idx]) || (buildingGrid && buildingGrid[idx])) {
        amount[idx] = 0;
        amountFrac[idx] = 0;
        variant[idx] = CRYSTAL_NONE;
        growthScale[idx] = 0;
        roots[idx] = 0;
        needsRebuild = true;
        continue;
      }

      const v = variant[idx];
      // Viridian (green) crystals are strictly finite: zero maturation, root spread, or sprouting.
      if (v === CRYSTAL_VIRIDIAN || cs.loose[idx]) continue;
      const ionVoltaicMult =
        v === CRYSTAL_VOLTAIC
          ? Math.max(
              sim.ionStormActive || sim.disasters?.ionStormActive ? 2.0 : 1.0,
              cs.voltaicSpreadMult > 1 ? cs.voltaicSpreadMult : 1.0
            )
          : 1.0;
      const surgeBloomMult =
        (sim.acidSurgeActive || cs.hyperBloomMult > 1) && (moisture[idx] || 0) >= 0.45
          ? Math.max(2.2, cs.hyperBloomMult || 1.0)
          : 1.0;
      const baseVariantMult = v === CRYSTAL_VOLTAIC ? 0.65 * ionVoltaicMult : v === CRYSTAL_STARFIRE ? 0.85 : 1.0;
      const variantMult = baseVariantMult * surgeBloomMult;

      // Grow existing surface crystal up to maxAmount (suppressed in Nomadic Protocol so deposits remain strictly finite)
      if (!suppressRegrowth && amt < CRYSTAL_CONFIG.maxAmount) {
        const selfMoistMult = getMoistureFactor(moisture[idx]);
        amountFrac[idx] += baseMaturationRate * selfMoistMult * variantMult * stepDt;
        if (amountFrac[idx] >= 1.0) {
          const add = Math.floor(amountFrac[idx]);
          amountFrac[idx] -= add;
          amount[idx] = Math.min(CRYSTAL_CONFIG.maxAmount, amt + add);
          needsRebuild = true;
        }
      }

      // Maintain own root saturation
      if (!suppressRegrowth && roots[idx] < 1.0) {
        roots[idx] = Math.min(1.0, roots[idx] + 0.2 * stepDt);
        needsRebuild = true;
      }

      // Spread roots into neighboring tiles (proportional to density)
      if (suppressRegrowth) continue;
      const densityFactor = 0.45 + 0.55 * (amt / CRYSTAL_CONFIG.maxAmount);
      const emitStrength = baseSpreadRate * variantMult * densityFactor * stepDt;

      for (let d = 0; d < DIRS_8.length; d++) {
        const dir = DIRS_8[d];
        const dx = dir[0];
        const dz = dir[1];
        const weight = dir[2];
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
        const nIdx = nz * MAP_SIZE + nx;
        // A saturated, occupied neighbor can neither absorb roots nor sprout.
        // An empty one still needs the normal eligibility and reserve checks.
        if (roots[nIdx] >= 1 && amount[nIdx] !== 0) continue;
        if (!cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid)) continue;

        if (roots[nIdx] < 1.0) {
          const nMoistMult = getMoistureFactor(moisture[nIdx]);
          const deltaRoot = emitStrength * weight * nMoistMult;
          roots[nIdx] = Math.min(1.0, roots[nIdx] + deltaRoot);
          if (!rootVariant[nIdx]) rootVariant[nIdx] = v;
          needsRebuild = true;
        }

        // Sprout new surface crystal once root > 0.45 (bounded by nearby Seep reserve when seepNodes exist)
        if (amount[nIdx] === 0 && roots[nIdx] > 0.45) {
          let sproutAmt = 8;
          if (map.seepNodes.length > 0) {
            sproutAmt = 0;
            for (let ni = 0; ni < map.seepNodes.length; ni++) {
              const node = map.seepNodes[ni];
              if (node.reserve === undefined) node.reserve = node.starter ? 0 : 850;
              if (node.reserve > 0 && Math.hypot(nx - node.tx, nz - node.tz) <= 4.5) {
                sproutAmt = Math.min(8, node.reserve);
                node.reserve -= sproutAmt;
                if (cs.seepReserves) cs.seepReserves[ni] = node.reserve;
                break;
              }
            }
          }
          if (sproutAmt > 0) {
            const sproutVar = rootVariant[nIdx] && rootVariant[nIdx] !== CRYSTAL_VIRIDIAN ? rootVariant[nIdx] : v;
            amount[nIdx] = sproutAmt;
            variant[nIdx] = sproutVar;
            growthScale[nIdx] = 0.38;
            rowCounts[nz]++;
            needsRebuild = true;
          }
        }
      }
    }
  }

  // 3. Seep Mother Node periodic spore regrowth pulse (every 18s while reserve > 0)
  if (shouldSeep) {
    cs.seepTimer -= CRYSTAL_CONFIG.seepPulseInterval;
    if (!cs.seepReserves) cs.seepReserves = [];
    for (let ni = 0; ni < map.seepNodes.length; ni++) {
      const node = map.seepNodes[ni];
      if (node.reserve === undefined) node.reserve = node.starter ? 0 : 850;
      if (node.maxReserve === undefined) node.maxReserve = node.reserve;
      if (node.reserve <= 0 || node.variant === CRYSTAL_VIRIDIAN) {
        if (node.reserve <= 0) cs.seepReserves[ni] = 0;
        continue;
      }

      needsRebuild = true;
      if (sim.effects) {
        const { x: wx, z: wz } = map.tileToWorld(node.tx, node.tz);
        const fx = {
          type: 'spore_pulse',
          x: wx,
          y: map.getHeightAtWorld(wx, wz) + 0.4,
          z: wz,
          variant: node.variant,
          radius: 7.0,
          life: 1.4,
          maxLife: 1.4,
        };
        if (typeof sim.pushEffect === 'function') sim.pushEffect(fx);
        else sim.effects.push(fx);
      }

      forEachSeepNeighborhoodTile(map, node, 3, 3.2, (idx, dist, tx, tz) => {
        const biome = map.biomes[idx];
        if (
          biome !== BIOME.CONCRETE &&
          biome !== BIOME.ASPHALT &&
          !(buildingGrid && buildingGrid[idx]) &&
          !(obstructGrid && obstructGrid[idx])
        ) {
          cs.roots[idx] = Math.min(1.0, cs.roots[idx] + 0.42);
          cs.rootVariant[idx] = node.variant;
        }

        const reserve = node.reserve ?? 0;
        if (reserve > 0 && dist <= 2.6 && cs.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid)) {
          const room = cs.amount[idx] === 0 ? 18 : Math.min(18, CRYSTAL_CONFIG.maxAmount - cs.amount[idx]);
          const addAmt = Math.min(room, reserve);
          if (addAmt > 0) {
            if (cs.amount[idx] === 0) {
              cs.amount[idx] = addAmt;
              cs.variant[idx] = node.variant;
              cs.growthScale[idx] = 0.38;
            } else {
              cs.amount[idx] = Math.min(CRYSTAL_CONFIG.maxAmount, cs.amount[idx] + addAmt);
            }
            node.reserve = reserve - addAmt;
          }
        }
      });
      cs.seepReserves[ni] = node.reserve;
    }
  }

  // 4. Rebuild GPU-ready root texture & instanced crystal array only when modified
  if (needsRebuild) {
    cs.rebuildRenderData();
  }
}

/**
 * Applies Vitrix radiation / corrosion damage to unshielded units standing on dense crystals,
 * emitting a throttled 'CORROSION!' warning for friendly units.
 */
export function applyEnvironmentalHazards(sim: CrystalSimLike | null | undefined, dt: number): void {
  if (!sim || !sim.crystalSim || !sim.map || !sim.units || dt <= 0) return;
  const cs = sim.crystalSim;
  const map = sim.map;
  const cfg = CRYSTAL_CONFIG as typeof CRYSTAL_CONFIG & CrystalConfigExtended;
  cs.corrosionAlertCooldown = Math.max(0, (cs.corrosionAlertCooldown || 0) - dt);

  for (let i = sim.units.length - 1; i >= 0; i--) {
    const u = sim.units[i];
    if (!u || u.hp <= 0) continue;
    u.takingRad = false;

    const teamState = sim.teams?.[u.team];
    const factionDef = teamState ? FACTIONS[teamState.faction] : null;

    const tx = clamp(Math.floor(u.x / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(u.z / TILE_SIZE), 0, MAP_SIZE - 1);
    const idx = tz * MAP_SIZE + tx;

    // Bio-synthetic Vitrix symbionts (e.g. Chitin Covenant) regenerate HP on Vitrix roots/crystals (ground units only)
    if (factionDef && factionDef.vitrixRegen > 0 && !u.flying) {
      if (cs.roots[idx] > 0.15 || cs.amount[idx] > 0) {
        if (u.hp < u.maxHp) {
          const regenMult =
            (sim.relics?.getTeamBonuses?.(u.team)?.vitrixRegenMult ?? 1.0) *
            (sim.strategy?.getDoctrineBonuses?.(u.team)?.regenMult ?? 1.0);
          const healed = spendRepairAlloy(
            sim,
            u.team,
            Math.min(u.maxHp - u.hp, factionDef.vitrixRegen * regenMult * dt),
            REPAIR_CONFIG.selfAlloyPerHp,
            dt
          );
          u.hp += healed;
          const prevBioHeal = typeof u._bioHealTimer === 'number' ? u._bioHealTimer : 0;
          u._bioHealTimer = Math.max(0, prevBioHeal - dt);
          if (healed > 0 && (u._bioHealTimer as number) <= 0) {
            u._bioHealTimer = 0.55;
            const fx = {
              type: 'bio_spark',
              x: u.x,
              y: (u.y ?? map.getHeightAtWorld(u.x, u.z)) + 0.7,
              z: u.z,
              variant: cs.variant[idx] || CRYSTAL_VIRIDIAN,
              color: '#9eff38',
              radius: 0.9,
              life: 0.4,
              maxLife: 0.4,
            };
            if (typeof sim.pushEffect === 'function') {
              sim.pushEffect(fx);
            } else if (sim.effects) {
              sim.effects.push(fx);
            }
          }
        }
      }
    }

    if (factionDef?.vitrixImmune || u.radResist >= 1.0) continue;

    const amt = cs.amount[idx];
    if (amt >= 20 && cs.variant[idx] !== CRYSTAL_NONE) {
      const baseDps =
        cs.variant[idx] === CRYSTAL_STARFIRE
          ? (cfg.starfireRadDps ?? 9.5)
          : cs.variant[idx] === CRYSTAL_VOLTAIC
            ? CRYSTAL_CONFIG.voltaicRadDps
            : CRYSTAL_CONFIG.viridianRadDps;
      const dps = baseDps * (1.0 - (u.radResist || 0));
      if (dps > 0) {
        u.takingRad = true;
        const lt = sim.localTeam ?? 0;
        if (lt >= 0 && u.team === lt && cs.corrosionAlertCooldown <= 0) {
          cs.corrosionAlertCooldown = 4.0;
          if (sim.popups) {
            sim.popups.push({
              ...popupText('popup.corrosion'),
              x: u.x,
              y: (u.y ?? map.getHeightAtWorld(u.x, u.z)) + 2.2,
              z: u.z,
              team: lt,
              color: '#a8ff4a',
              life: 1.4,
              maxLife: 1.4,
            });
          }
          if (typeof sim.pushAlert === 'function') {
            sim.pushAlert('corrosion', 'CORROSION! Unit taking Vitrix radiation!', u.x, u.z, lt, {
              key: 'alert.corrosion',
            });
          }
        }
        if (typeof sim.damageUnit === 'function') {
          sim.damageUnit(u, dps * dt, null, { isRadiation: true });
        } else {
          u.hp = Math.max(0, u.hp - dps * dt);
        }
      }
    }
  }
}
