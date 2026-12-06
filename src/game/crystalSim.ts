/**
 * Dual-Layer Vitrix Crystal Simulation:
 * - Underground root veins (roots[6400], 0..1)
 * - Surface crystals (amount[6400], 0..100; variant[6400], 0=none, 1=viridian, 2=voltaic)
 * - Moisture acceleration (2.2x), 18s Seep Mother Node spore regrowth pulses
 * - Radiation DPS on unshielded units standing on dense crystal tiles
 * - Voltaic chain-reaction detonations
 * - GPU-ready rootTexData (RGBA8 80x80) and instanced Float32Array (8 floats/crystal)
 */

import { TILE_SIZE, MAP_SIZE, clamp, lerp } from '../engine/math.js';
import { CRYSTAL_CONFIG, FACTIONS } from './config.js';
import { BIOME, getSpawnZoneBounds } from './mapGen.js';
import type { BuildingState, NetCrystalSnapshot, SimulationLike, TeamState, UnitState } from './types.js';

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
  pushAlert?: (kind: string, message: string, x: number, z: number, team: number) => void;
}

export function getCrystalUnitValue(variant: number): number {
  const cfg = CRYSTAL_CONFIG as typeof CRYSTAL_CONFIG & CrystalConfigExtended;
  if (variant === CRYSTAL_STARFIRE) return cfg.starfireValue ?? STARFIRE_VALUE;
  if (variant === CRYSTAL_VOLTAIC) return CRYSTAL_CONFIG.voltaicValue;
  if (variant === CRYSTAL_VIRIDIAN) return CRYSTAL_CONFIG.viridianValue;
  return 0;
}

export const MAX_CRYSTAL_INSTANCES = MAP_SIZE * MAP_SIZE;
export const CRYSTAL_INSTANCE_STRIDE = 8; // wx, wy, wz, scale, yaw, phase, variant, objectId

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

export class CrystalSim {
  map: CrystalMapLike;
  rng: unknown;
  roots: Float32Array;
  amount: Uint8Array;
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
  _lastAppliedNetRef?: unknown;

  constructor(map: CrystalMapLike, rng?: unknown) {
    this.map = map;
    this.rng = rng;
    const N = MAP_SIZE * MAP_SIZE;

    this.roots = new Float32Array(N);
    this.amount = new Uint8Array(N);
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
    this._instanceBuffer = new Float32Array(MAX_CRYSTAL_INSTANCES * CRYSTAL_INSTANCE_STRIDE);
    this.instanceCount = 0;
    this.instanceData = this._instanceBuffer.subarray(0, 0);
    this.activeCrystalTiles = new Int32Array(N);
    this.activeCrystalCount = 0;
    this._rowActiveCounts = new Uint16Array(MAP_SIZE);
    this._crystalWorldX = new Float32Array(N);
    this._crystalWorldY = new Float32Array(N);
    this._crystalWorldZ = new Float32Array(N);
    this._crystalWorldX.fill(NaN);

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        this.phase[idx] = tileHash(tx, tz, 11);
        this.yaw[idx] = tileHash(tx, tz, 29) * Math.PI * 2;
      }
    }

    // Seed initial crystals and roots
    for (const c of map.initialCrystals) {
      if (!map.inBounds(c.tx, c.tz)) continue;
      const idx = c.tz * MAP_SIZE + c.tx;
      this.amount[idx] = clamp(Math.round(c.amount), 1, CRYSTAL_CONFIG.maxAmount);
      this.variant[idx] = c.variant || CRYSTAL_VIRIDIAN;
      this.rootVariant[idx] = this.variant[idx];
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
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tx = node.tx + dx;
          const tz = node.tz + dz;
          if (!map.inBounds(tx, tz)) continue;
          const d = Math.hypot(dx, dz);
          if (d <= 3.2) {
            const idx = tz * MAP_SIZE + tx;
            const biome = map.biomes[idx];
            if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) continue;
            this.roots[idx] = Math.max(this.roots[idx], clamp(0.8 - d * 0.18, 0.2, 0.95));
            if (!this.rootVariant[idx]) this.rootVariant[idx] = node.variant;
          }
        }
      }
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
    if (this.map.walkGrid[idx] !== 1) return false;
    const biome = this.map.biomes[idx];
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (buildingGrid && buildingGrid[idx]) return false;
    if (propGrid && propGrid[idx]) return false;
    if (!ignoreFieldMask && this.fieldMask && this.map.seepNodes.length > 0 && this.fieldMask[idx] === 0) {
      return false;
    }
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

  getTileCrystalWorldPos(tx: number, tz: number): { x: number; y: number; z: number } {
    const idx = tz * MAP_SIZE + tx;
    let wx = this._crystalWorldX[idx];
    let wy = this._crystalWorldY[idx];
    let wz: number;
    if (Number.isNaN(wx)) {
      const jitterX = (tileHash(tx, tz, 53) - 0.5) * 0.5;
      const jitterZ = (tileHash(tx, tz, 71) - 0.5) * 0.5;
      wx = (tx + 0.5) * TILE_SIZE + jitterX;
      wz = (tz + 0.5) * TILE_SIZE + jitterZ;
      wy = this.map.getHeightAtWorld(wx, wz);
      this._crystalWorldX[idx] = wx;
      this._crystalWorldY[idx] = wy;
      this._crystalWorldZ[idx] = wz;
    } else {
      wz = this._crystalWorldZ[idx];
      if (Number.isNaN(wy)) {
        wy = this.map.getHeightAtWorld(wx, wz);
        this._crystalWorldY[idx] = wy;
      }
    }
    return { x: wx, y: wy, z: wz };
  }

  getTileValue(tx: number, tz: number): number {
    if (!this.map.inBounds(tx, tz)) return 0;
    const idx = tz * MAP_SIZE + tx;
    if (this.amount[idx] <= 0) return 0;
    return getCrystalUnitValue(this.variant[idx]);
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
    if (!this.map) return 0;
    const centerTx = Math.round(cxTx);
    const centerTz = Math.round(czTx);
    const outerR = Math.max(2.5, opts.radiusTiles ?? 4.6);
    const innerR = Math.max(0, opts.clearInnerTiles ?? 1.4);
    const minAmt = clamp(Math.round(opts.minAmount ?? 78), 1, CRYSTAL_CONFIG.maxAmount);
    const maxAmt = clamp(Math.round(opts.maxAmount ?? 100), minAmt, CRYSTAL_CONFIG.maxAmount);

    const sim = opts.sim ?? null;
    const spawnBounds = (this.map.spawns || []).map((s) => getSpawnZoneBounds(s));
    const salvageNodes = this.map.salvageNodes || [];
    const buildingGrid = sim?.pathfinder?.buildingGrid || this._lastBuildingGrid || null;
    const obstructGrid = sim?.crystalObstructGrid || sim?.pathfinder?.propGrid || this._lastObstructGrid || null;

    const isBlockedZone = (tx: number, tz: number): boolean => {
      for (let i = 0; i < spawnBounds.length; i++) {
        const b = spawnBounds[i];
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return true;
      }
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) return true;
      }
      return false;
    };

    const rCeil = Math.ceil(outerR);
    let seeded = 0;
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      const tz = centerTz + dz;
      if (tz < 1 || tz >= MAP_SIZE - 1) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const tx = centerTx + dx;
        if (tx < 1 || tx >= MAP_SIZE - 1) continue;
        const dist = Math.hypot(dx, dz);
        if (dist < innerR || dist > outerR) continue;
        const idx = tz * MAP_SIZE + tx;
        if (this.fieldMask) this.fieldMask[idx] = 1;
        if (isBlockedZone(tx, tz)) continue;
        if (!this.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid, true)) continue;

        const h = tileHash(tx, tz, 173);
        const denseZone = dist <= outerR * 0.72;
        if (denseZone ? h > 0.9 : h > 0.62) continue;

        const amt = Math.round(lerp(minAmt, maxAmt, tileHash(tx, tz, 211)));
        this.roots[idx] = Math.max(this.roots[idx], denseZone ? 0.96 : 0.78);
        this.rootVariant[idx] = CRYSTAL_STARFIRE;
        this.variant[idx] = CRYSTAL_STARFIRE;
        this.amount[idx] = clamp(Math.max(this.amount[idx], amt), 1, CRYSTAL_CONFIG.maxAmount);
        this.amountFrac[idx] = 0;
        this.growthScale[idx] = 0.38;
        seeded++;
      }
    }

    if (seeded > 0) {
      this._dirty = true;
      this.rebuildRenderData();
    }
    return seeded;
  }

  /**
   * Seeds dense Starfire Vitrix vents around an Orbital Crash crater rim
   * without blocking any player spawn zone or salvage relay pad.
   */
  seedStarfireRing(cxTx: number, czTx: number, radiusTiles = 6, sim: CrystalSimLike | null = null): number {
    if (!this.map) return 0;
    const centerTx = Math.round(cxTx);
    const centerTz = Math.round(czTx);
    const r = Math.max(2, Number(radiusTiles) || 6);
    const innerR = Math.max(1.5, r * 0.55);
    const rimOuterR = r + 1.4;
    const outerR = r + 2.6;

    const spawnBounds = (this.map.spawns || []).map((s) => getSpawnZoneBounds(s));
    const salvageNodes = this.map.salvageNodes || [];
    const buildingGrid = sim?.pathfinder?.buildingGrid || this._lastBuildingGrid || null;
    const obstructGrid = sim?.crystalObstructGrid || sim?.pathfinder?.propGrid || this._lastObstructGrid || null;

    const isBlockedZone = (tx: number, tz: number): boolean => {
      for (let i = 0; i < spawnBounds.length; i++) {
        const b = spawnBounds[i];
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return true;
      }
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) return true;
      }
      return false;
    };

    const rCeil = Math.ceil(outerR + 2);
    let seeded = 0;
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      const tz = centerTz + dz;
      if (tz < 1 || tz >= MAP_SIZE - 1) continue;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const tx = centerTx + dx;
        if (tx < 1 || tx >= MAP_SIZE - 1) continue;
        const dist = Math.hypot(dx, dz);
        if (dist > outerR + 2.0) continue;

        const idx = tz * MAP_SIZE + tx;
        if (this.fieldMask) this.fieldMask[idx] = 1;
        if (dist < innerR || dist > outerR) continue;
        if (isBlockedZone(tx, tz)) continue;
        if (!this.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid, true)) continue;

        const h = tileHash(tx, tz, 97);
        const inDenseRim = dist <= rimOuterR;
        if (inDenseRim ? h > 0.88 : h > 0.45) continue;

        const targetAmt = inDenseRim
          ? Math.round(68 + tileHash(tx, tz, 131) * 28)
          : Math.round(36 + tileHash(tx, tz, 131) * 28);
        this.roots[idx] = Math.max(this.roots[idx], inDenseRim ? 0.95 : 0.72);
        this.rootVariant[idx] = CRYSTAL_STARFIRE;
        this.variant[idx] = CRYSTAL_STARFIRE;
        this.amount[idx] = clamp(Math.max(this.amount[idx], targetAmt), 1, CRYSTAL_CONFIG.maxAmount);
        this.amountFrac[idx] = 0;
        this.growthScale[idx] = 0.38;
        seeded++;
      }
    }

    if (seeded > 0) {
      this.rebuildRenderData();
    }
    return seeded;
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
    const roots = this.roots;
    const amount = this.amount;
    const variant = this.variant;
    const rootVariant = this.rootVariant;
    const growthScale = this.growthScale;
    const yawArr = this.yaw;
    const phaseArr = this.phase;
    const biomes = this.map.biomes;
    const moisture = this.map.moisture;
    const rootTexData = this.rootTexData;
    const instBuf = this._instanceBuffer;
    const activeTiles = this.activeCrystalTiles;
    const rowCounts = this._rowActiveCounts;
    rowCounts.fill(0);
    const cwx = this._crystalWorldX;
    const cwy = this._crystalWorldY;
    const cwz = this._crystalWorldZ;
    let count = 0;

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      const rowOff = tz * MAP_SIZE;
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = rowOff + tx;
        const biome = biomes[idx];
        let root = clamp(roots[idx], 0, 1);
        if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) {
          root = 0;
          roots[idx] = 0;
        }
        const amt = amount[idx];
        const v = variant[idx];
        const rv = v || rootVariant[idx] || CRYSTAL_VIRIDIAN;

        // Root texture RGBA matching TERRAIN_CEL_FS:
        // R=Viridian, G=Voltaic, B=Moisture, A=255 (Starfire sets both R & G)
        const texOff = idx << 2;
        const rootByte = root > 0 ? clamp(Math.round(root * 255), 0, 255) : 0;
        rootTexData[texOff] = rv === CRYSTAL_VIRIDIAN || rv === CRYSTAL_STARFIRE ? rootByte : 0;
        rootTexData[texOff + 1] = rv === CRYSTAL_VOLTAIC || rv === CRYSTAL_STARFIRE ? rootByte : 0;
        rootTexData[texOff + 2] = clamp(Math.round((moisture[idx] || 0) * 255), 0, 255);
        rootTexData[texOff + 3] = 255;

        if (amt > 0 && v !== CRYSTAL_NONE && count < MAX_CRYSTAL_INSTANCES) {
          if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) {
            amount[idx] = 0;
            this.amountFrac[idx] = 0;
            variant[idx] = CRYSTAL_NONE;
            growthScale[idx] = 0;
            continue;
          }
          let wx = cwx[idx];
          let wy = cwy[idx];
          let wz: number;
          if (Number.isNaN(wx)) {
            const jitterX = (tileHash(tx, tz, 53) - 0.5) * 0.5;
            const jitterZ = (tileHash(tx, tz, 71) - 0.5) * 0.5;
            wx = (tx + 0.5) * TILE_SIZE + jitterX;
            wz = (tz + 0.5) * TILE_SIZE + jitterZ;
            wy = this.map.getHeightAtWorld(wx, wz);
            cwx[idx] = wx;
            cwy[idx] = wy;
            cwz[idx] = wz;
          } else {
            wz = cwz[idx];
            if (Number.isNaN(wy)) {
              wy = this.map.getHeightAtWorld(wx, wz);
              cwy[idx] = wy;
            }
          }

          // 4 visual growth stages mapped cleanly from amount 1..100
          const stageScale =
            amt < 25
              ? 0.62 + (amt / 25) * 0.18
              : amt < 50
                ? 0.8 + ((amt - 25) / 25) * 0.16
                : amt < 75
                  ? 0.96 + ((amt - 50) / 25) * 0.16
                  : 1.12 + ((amt - 75) / 25) * 0.18;

          const ease = growthScale[idx] > 0 ? growthScale[idx] : 1.0;
          const scale = stageScale * ease;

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
    }

    this.activeCrystalCount = count;
    this.instanceCount = count;
    this.instanceData = instBuf.subarray(0, count * CRYSTAL_INSTANCE_STRIDE);
    this._dirty = false;
    this.version++;
    this.renderVersion++;
  }

  packNet(): NetCrystalSnapshot {
    const seepReserves = (this.seepReserves || []).map((r) => Math.max(0, Math.round(r || 0)));
    if (this._netPackCache && this._netPackCache.version === this.version) {
      return {
        version: this.version,
        tiles: this._netPackCache.tiles,
        seepReserves,
      };
    }
    const tiles: number[][] = [];
    const N = this.amount.length;
    for (let idx = 0; idx < N; idx++) {
      const amt = this.amount[idx];
      const rootByte = clamp(Math.round(this.roots[idx] * 255), 0, 255);
      if (amt <= 0 && rootByte <= 0) continue;
      const v = amt > 0 ? this.variant[idx] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
      const rv = this.rootVariant[idx] || v;
      const growthByte = amt > 0 ? clamp(Math.round((this.growthScale[idx] || 0) * 255), 0, 255) : 0;
      tiles.push([idx, amt, v, rootByte, rv, growthByte]);
    }
    this._netPackCache = { version: this.version, tiles };
    return {
      version: this.version,
      tiles,
      seepReserves,
    };
  }

  applyNet(data: NetCrystalSnapshot | null | undefined): boolean {
    if (!data || !Array.isArray(data.tiles)) return false;
    if (this._lastAppliedNetRef === data) return true;

    this.amount.fill(0);
    this.variant.fill(0);
    this.growthScale.fill(0);
    this.amountFrac.fill(0);
    this.roots.fill(0);
    this.rootVariant.fill(0);

    const N = this.amount.length;
    for (let i = 0; i < data.tiles.length; i++) {
      const row = data.tiles[i];
      if (!Array.isArray(row)) continue;
      const idx = row[0];
      if (typeof idx !== 'number' || idx < 0 || idx >= N) continue;
      const amt = clamp(Math.round(row[1] || 0), 0, CRYSTAL_CONFIG.maxAmount);
      const v = amt > 0 ? row[2] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
      const rootByte = clamp(Math.round(row[3] || 0), 0, 255);
      const rv = row[4] || v;
      const growthByte = clamp(Math.round(row[5] || 0), 0, 255);
      this.amount[idx] = amt;
      this.variant[idx] = v;
      this.roots[idx] = rootByte / 255;
      this.rootVariant[idx] = rv;
      this.growthScale[idx] = amt > 0 ? growthByte / 255 : 0;
    }

    if (Array.isArray(data.seepReserves)) {
      const len = data.seepReserves.length;
      if (!this.seepReserves) this.seepReserves = [];
      for (let i = 0; i < len; i++) {
        const r = Math.max(0, Number(data.seepReserves[i]) || 0);
        this.seepReserves[i] = r;
        if (Array.isArray(this.map?.seepNodes) && this.map.seepNodes[i]) {
          this.map.seepNodes[i].reserve = r;
        }
      }
    }

    this._lastAppliedNetRef = data;
    this.rebuildRenderData();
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
        Math.round(frac * 10000) / 10000,
        Math.round(gs * 10000) / 10000,
      ]);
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
    this.amount.fill(0);
    this.variant.fill(0);
    this.growthScale.fill(0);
    this.amountFrac.fill(0);
    this.roots.fill(0);
    this.rootVariant.fill(0);

    const N = this.amount.length;
    if (Array.isArray(data.tiles)) {
      for (let i = 0; i < data.tiles.length; i++) {
        const row: unknown = data.tiles[i];
        if (!Array.isArray(row)) continue;
        const idx = row[0];
        if (typeof idx !== 'number' || idx < 0 || idx >= N) continue;
        const amt = clamp(Math.round(row[1] || 0), 0, CRYSTAL_CONFIG.maxAmount);
        this.amount[idx] = amt;
        this.variant[idx] = amt > 0 ? row[2] || CRYSTAL_VIRIDIAN : CRYSTAL_NONE;
        this.roots[idx] = clamp(Number(row[3]) || 0, 0, 1);
        this.rootVariant[idx] = row[4] || this.variant[idx];
        this.amountFrac[idx] = Math.max(0, Number(row[5]) || 0);
        this.growthScale[idx] = amt > 0 ? clamp(Number(row[6]) || 1.0, 0, 1) : 0;
      }
    }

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

    if (Array.isArray(data.seepReserves)) {
      this.seepReserves = [];
      for (let i = 0; i < data.seepReserves.length; i++) {
        const r = Math.max(0, Number(data.seepReserves[i]) || 0);
        this.seepReserves[i] = r;
        if (Array.isArray(this.map?.seepNodes) && this.map.seepNodes[i]) {
          this.map.seepNodes[i].reserve = r;
        }
      }
    }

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

    // AoE damage to units
    if (sim.units) {
      for (let i = sim.units.length - 1; i >= 0; i--) {
        const u = sim.units[i];
        if (!u || u.hp <= 0) continue;
        const dist = Math.hypot(u.x - wx, u.z - wz);
        if (dist <= radius + (u.radius || 0.5)) {
          const falloff = 1.0 - 0.45 * clamp(dist / radius, 0, 1);
          const dmg = blastDamage * falloff;
          if (typeof sim.damageUnit === 'function') {
            sim.damageUnit(u, dmg, null, { isCrystalBlast: true });
          } else {
            u.hp = Math.max(0, u.hp - dmg);
          }
        }
      }
    }

    // AoE damage to buildings
    if (sim.buildings) {
      for (let i = sim.buildings.length - 1; i >= 0; i--) {
        const b = sim.buildings[i];
        if (!b || b.hp <= 0) continue;
        const dist = Math.hypot(b.x - wx, b.z - wz);
        if (dist <= radius + 1.5) {
          const falloff = 1.0 - 0.5 * clamp(dist / (radius + 1.5), 0, 1);
          const dmg = blastDamage * falloff * 0.75;
          if (typeof sim.damageBuilding === 'function') {
            sim.damageBuilding(b, dmg, null);
          } else {
            b.hp = Math.max(0, b.hp - dmg);
          }
        }
      }
    }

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
        const splashRadius = 4.5;
        if (Array.isArray(sim.units)) {
          for (let ui = sim.units.length - 1; ui >= 0; ui--) {
            const u = sim.units[ui];
            if (!u || u.hp <= 0) continue;
            const d = Math.hypot(u.x - w.x, u.z - w.z);
            if (d <= splashRadius + (u.radius || 0.5)) {
              const falloff = 1.0 - 0.5 * clamp(d / splashRadius, 0, 1);
              const dmg = 95 * falloff;
              if (typeof sim.damageUnit === 'function') {
                sim.damageUnit(u, dmg, null, { isCrystalBlast: true });
              } else {
                u.hp = Math.max(0, u.hp - dmg);
              }
            }
          }
        }
        if (Array.isArray(sim.buildings)) {
          for (let bi = sim.buildings.length - 1; bi >= 0; bi--) {
            const b = sim.buildings[bi];
            if (!b || b.hp <= 0) continue;
            const d = Math.hypot(b.x - w.x, b.z - w.z);
            if (d <= splashRadius + 1.5) {
              const falloff = 1.0 - 0.5 * clamp(d / (splashRadius + 1.5), 0, 1);
              const dmg = 95 * falloff * 0.75;
              if (typeof sim.damageBuilding === 'function') {
                sim.damageBuilding(b, dmg, null);
              } else {
                b.hp = Math.max(0, b.hp - dmg);
              }
            }
          }
        }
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

  // Accumulate dt and throttle 144x144 spread + GPU render buffer rebuilds to 4 Hz (every 5th tick)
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
    const sproutedThisTick = new Set<number>();

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      if (rowCounts[tz] === 0) continue;
      const rowOff = tz * MAP_SIZE;
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = rowOff + tx;
        if (sproutedThisTick.has(idx)) continue;
        const amt = amount[idx];
        if (amt <= 0) continue;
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
        const selfMoistMult = getMoistureFactor(moisture[idx]);

        // Grow existing surface crystal up to maxAmount (suppressed in Nomadic Protocol so deposits remain strictly finite)
        if (!suppressRegrowth && amt < CRYSTAL_CONFIG.maxAmount) {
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
          if (!cs.canTileGrowCrystal(nx, nz, buildingGrid, obstructGrid)) continue;

          const nMoistMult = getMoistureFactor(moisture[nIdx]);
          const deltaRoot = emitStrength * weight * nMoistMult;
          if (roots[nIdx] < 1.0) {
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
              amount[nIdx] = sproutAmt;
              variant[nIdx] = rootVariant[nIdx] || v;
              growthScale[nIdx] = 0.38;
              rowCounts[nz]++;
              sproutedThisTick.add(nIdx);
              needsRebuild = true;
            }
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
      if (node.reserve <= 0) {
        cs.seepReserves[ni] = 0;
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

      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const tx = node.tx + dx;
          const tz = node.tz + dz;
          if (!map.inBounds(tx, tz)) continue;
          const dist = Math.hypot(dx, dz);
          if (dist > 3.2) continue;

          const idx = tz * MAP_SIZE + tx;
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

          if (node.reserve > 0 && dist <= 2.6 && cs.canTileGrowCrystal(tx, tz, buildingGrid, obstructGrid)) {
            const room = cs.amount[idx] === 0 ? 18 : Math.min(18, CRYSTAL_CONFIG.maxAmount - cs.amount[idx]);
            const addAmt = Math.min(room, node.reserve);
            if (addAmt > 0) {
              if (cs.amount[idx] === 0) {
                cs.amount[idx] = addAmt;
                cs.variant[idx] = node.variant;
                cs.growthScale[idx] = 0.38;
              } else {
                cs.amount[idx] = Math.min(CRYSTAL_CONFIG.maxAmount, cs.amount[idx] + addAmt);
              }
              node.reserve -= addAmt;
            }
          }
        }
      }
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
          u.hp = Math.min(u.maxHp, u.hp + factionDef.vitrixRegen * regenMult * dt);
          const prevBioHeal = typeof u._bioHealTimer === 'number' ? u._bioHealTimer : 0;
          u._bioHealTimer = Math.max(0, prevBioHeal - dt);
          if ((u._bioHealTimer as number) <= 0) {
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
              text: 'CORROSION!',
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
            sim.pushAlert('corrosion', 'CORROSION! Unit taking Vitrix radiation!', u.x, u.z, lt);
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
