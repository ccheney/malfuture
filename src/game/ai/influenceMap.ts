/**
 * Cognitive AI 2.0 — Layer 2: 36x36 Coarse Spatial Influence Maps.
 *
 * Maintains five 36x36 Float32Array spatial fields (1296 cells each):
 *  - `threat`:        Gaussian/radial danger from known enemy units & defense buildings
 *  - `control`:       Radial friendly strength from own units & buildings
 *  - `vulnerability`: max(0, threat - control) over friendly structures/harvesters + damage alerts
 *  - `resource`:      Explored crystal clusters (Viridian/Voltaic/Starfire), Relays, Geo-Vents, Caches, Relics
 *  - `flankCorridor`: Traversable off-main-lane low-threat corridors near enemy routes (boosted on water/ford edges)
 *
 * Strictly zero FoW-cheating: reads ONLY from `perceptionSnapshot` (plus explored-gated crystals & static terrain).
 */

import { isSupportVehicle } from '../sim/supportOrders.js';
import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, UNITS } from '../config.js';
import { getCrystalMaxAmount } from '../crystalSim.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import { BIOME } from '../mapGen.js';
import { HIGH_GROUND_MIN_ELEV } from '../worldMechanics.js';
import { forEachMapTile } from './aiHelpers.js';
import type {
  AIBuildingState,
  AIFogLike,
  AIPerceptionSnapshot,
  AISimulationLike,
  DamageAlertEvent,
  KnownEnemyUnit,
  KnownOasisPing,
  KnownRelay,
} from './perception.js';

export const GRID_SIZE = 36;
export const INFLUENCE_UPDATE_INTERVAL = 1.0;

export type InfluenceLayerName =
  | 'threat'
  | 'control'
  | 'vulnerability'
  | 'resource'
  | 'flankCorridor'
  | 'cover'
  | 'highGround';

export interface InfluenceWorldCell {
  wx: number;
  wz: number;
  x: number;
  z: number;
  gx: number;
  gz: number;
}

export interface SafestTileResult extends InfluenceWorldCell {
  threat: number;
  control: number;
  score: number;
}

export interface AttackEntryResult extends InfluenceWorldCell {
  threat: number;
  control: number;
  flankCorridor: number;
  cover?: number;
  score: number;
}

export interface CoverSpotResult extends InfluenceWorldCell {
  cover: number;
  threat: number;
  control: number;
  score: number;
}

export interface ExpansionSpotResult extends InfluenceWorldCell {
  resource?: number;
  threat: number;
  control: number;
  score: number;
}

export interface RelocationBasinResult extends ExpansionSpotResult {
  crystalRichness: number;
  scrapRichness: number;
  basinScore: number;
}

export interface DefenseHotspotResult extends InfluenceWorldCell {
  vulnerability: number;
  threat: number;
  score: number;
}

export interface HighGroundSpotResult extends InfluenceWorldCell {
  highGround: number;
  elevation: number;
  threat: number;
  control: number;
  score: number;
}

export interface VitrixTurfSpotResult extends InfluenceWorldCell {
  vitrixDensity: number;
  threat: number;
  control: number;
  score: number;
}

interface MapElevationLike {
  size?: number;
  heights?: Float32Array;
  getHeightAtWorld?: (wx: number, wz: number) => number;
}

// Controllers initialize in sequence. Keep only the terrain analysis here.
// Known crossings, fog, threat and all other observations belong to each team.
interface TerrainAnalysis {
  remaining: number;
  mapSize: number;
  worldSize: number;
  biomes: Uint8Array;
  walkGrid: Uint8Array;
  ground: Float32Array;
  hover: Float32Array;
  edge: Float32Array;
  elevation: Float32Array;
  highGround: Float32Array;
}
const terrainAnalyses = new WeakMap<NonNullable<AISimulationLike['map']>, TerrainAnalysis>();

// In-place edits are possible between controllers or on a restored map.
// Compare whole words on the regular grids and rebuild for unaligned inputs.
function matchesGrid(copy: Uint8Array | Float32Array, current: Uint8Array | Float32Array): boolean {
  if (copy.byteLength !== current.byteLength || ((current.byteOffset | current.byteLength) & 3) !== 0) return false;
  const a = new Uint32Array(copy.buffer);
  const b = new Uint32Array(current.buffer, current.byteOffset, current.byteLength / 4);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const ENEMY_BUILDING_THREAT: Record<string, number> = {
  obelisk: 14.0,
  hive: 11.0,
  emptower: 10.0,
  sam: 9.0,
  sleeper: 9.0,
  artillery: 8.5,
  turret: 7.0,
  aegis_dome: 6.0,
  wallturret: 5.5,
  superweapon: 5.0,
  wonder: 5.0,
  yard: 4.5,
  launchpad: 4.5,
  factory: 3.0,
  helipad: 3.0,
  droidbay: 2.5,
};

const FRIENDLY_BUILDING_CONTROL: Record<string, number> = {
  obelisk: 12.5,
  hive: 10.5,
  emptower: 10.0,
  aegis_dome: 10.0,
  yard: 10.0,
  sam: 8.5,
  sleeper: 8.5,
  artillery: 8.5,
  turret: 7.0,
  wonder: 6.0,
  wallturret: 5.5,
  superweapon: 5.0,
  launchpad: 4.0,
};

function getCrystalValue(variant: number): number {
  if (variant === 3) return 24; // Starfire
  if (variant === 2) return 13; // Voltaic
  if (variant === 1) return 7; // Viridian
  return 0;
}

// Geometry alone depends on the home, target and cell size. Keep the
// products in their original order by retaining the two double-precision
// factors separately. Walkability, threat and sighted harvesters stay live.
interface FlankGeometry {
  homeX: number;
  homeZ: number;
  targetX: number;
  targetZ: number;
  cellSize: number;
  offLane: Float64Array;
  forwardArc: Float64Array;
  nearTarget: Uint8Array;
}
const flankGeometry = new WeakMap<AIInfluenceMap, FlankGeometry>();

export class AIInfluenceMap {
  _autoWorldSize: boolean;
  worldSize: number;
  gridSize: number;
  updateInterval: number;
  threat: Float32Array;
  control: Float32Array;
  vulnerability: Float32Array;
  resource: Float32Array;
  flankCorridor: Float32Array;
  cover: Float32Array;
  highGround: Float32Array;
  layers: Record<InfluenceLayerName, Float32Array>;
  _walkable: Float32Array;
  _baseWalkable: Float32Array;
  _hoverWalkable: Float32Array;
  _waterEdge: Float32Array;
  _cellElev: Float32Array;
  _friendlyMask: Float32Array;
  _crystalGrid: Float32Array;
  _scrapGrid: Float32Array;
  _cachedMap: AISimulationLike['map'] | null;
  _cachedWorldSize: number;
  _crossingSig: string;
  _lastKnownRelays: KnownRelay[] | null;
  _lastOasisPings: KnownOasisPing[] | null;
  _lastFog: AIFogLike | null;
  _lastBuildingGrid: Uint8Array | null;
  _lastMapSize: number;
  _lastUpdateTime: number;
  _hasUpdated: boolean;
  _enemyHarvsBuf: KnownEnemyUnit[];

  constructor(worldSize?: number) {
    this._autoWorldSize = worldSize === undefined;
    this.worldSize = worldSize !== undefined && Number.isFinite(worldSize) && worldSize > 0 ? worldSize : 160;
    this.gridSize = GRID_SIZE;
    this.updateInterval = INFLUENCE_UPDATE_INTERVAL;

    const N = GRID_SIZE * GRID_SIZE;
    this.threat = new Float32Array(N);
    this.control = new Float32Array(N);
    this.vulnerability = new Float32Array(N);
    this.resource = new Float32Array(N);
    this.flankCorridor = new Float32Array(N);
    this.cover = new Float32Array(N);
    this.highGround = new Float32Array(N);

    this.layers = {
      threat: this.threat,
      control: this.control,
      vulnerability: this.vulnerability,
      resource: this.resource,
      flankCorridor: this.flankCorridor,
      cover: this.cover,
      highGround: this.highGround,
    };

    // Cached static terrain masks (36x36)
    this._walkable = new Float32Array(N);
    this._baseWalkable = new Float32Array(N);
    this._hoverWalkable = new Float32Array(N);
    this._waterEdge = new Float32Array(N);
    this._cellElev = new Float32Array(N);
    this._friendlyMask = new Float32Array(N);
    this._crystalGrid = new Float32Array(N);
    this._scrapGrid = new Float32Array(N);
    this._cachedMap = null;
    this._cachedWorldSize = 0;
    this._crossingSig = '';
    this._lastKnownRelays = null;
    this._lastOasisPings = null;
    this._lastFog = null;
    this._lastBuildingGrid = null;
    this._lastMapSize = MAP_SIZE;

    this._lastUpdateTime = -Infinity;
    this._hasUpdated = false;
    this._enemyHarvsBuf = [];
  }

  get cellSize(): number {
    return this.worldSize / GRID_SIZE;
  }

  worldToCell(wx: number, wz: number): { gx: number; gz: number } {
    const cs = this.cellSize || 1;
    const x = Number.isFinite(wx) ? wx : this.worldSize * 0.5;
    const z = Number.isFinite(wz) ? wz : this.worldSize * 0.5;
    return {
      gx: clamp(Math.floor(x / cs), 0, GRID_SIZE - 1),
      gz: clamp(Math.floor(z / cs), 0, GRID_SIZE - 1),
    };
  }

  cellToWorld(gx: number, gz: number): { wx: number; wz: number; x: number; z: number } {
    const cs = this.cellSize;
    const cx = clamp(Math.round(Number.isFinite(gx) ? gx : 0), 0, GRID_SIZE - 1);
    const cz = clamp(Math.round(Number.isFinite(gz) ? gz : 0), 0, GRID_SIZE - 1);
    const wx = (cx + 0.5) * cs;
    const wz = (cz + 0.5) * cs;
    return { wx, wz, x: wx, z: wz };
  }

  sample(layerName: InfluenceLayerName, wx: number, wz: number): number {
    const arr = this.layers[layerName];
    if (!arr || !Number.isFinite(wx) || !Number.isFinite(wz)) return 0;

    const cs = this.cellSize || 1;
    const fx = clamp(wx / cs - 0.5, 0, GRID_SIZE - 1);
    const fz = clamp(wz / cs - 0.5, 0, GRID_SIZE - 1);

    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(GRID_SIZE - 1, x0 + 1);
    const z1 = Math.min(GRID_SIZE - 1, z0 + 1);
    const tx = fx - x0;
    const tz = fz - z0;

    const v00 = arr[z0 * GRID_SIZE + x0];
    const v10 = arr[z0 * GRID_SIZE + x1];
    const v01 = arr[z1 * GRID_SIZE + x0];
    const v11 = arr[z1 * GRID_SIZE + x1];

    const top = v00 + (v10 - v00) * tx;
    const bot = v01 + (v11 - v01) * tx;
    const val = top + (bot - top) * tz;
    return Number.isFinite(val) ? val : 0;
  }

  _applyGaussian(
    layer: Float32Array,
    wx: number,
    wz: number,
    peakValue: number,
    radiusWorld: number,
    sigmaScale: number,
    maxMode: boolean
  ): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !Number.isFinite(peakValue)) return;
    if (maxMode ? peakValue <= 0 : peakValue === 0) return;
    const r = Math.max(this.cellSize, Number.isFinite(radiusWorld) ? radiusWorld : 12);
    const cs = this.cellSize;
    const sigma = r * sigmaScale;
    const invTwoSigma2 = 1.0 / (2.0 * sigma * sigma);
    const r2 = r * r;

    const cx = clamp(Math.floor(wx / cs), 0, GRID_SIZE - 1);
    const cz = clamp(Math.floor(wz / cs), 0, GRID_SIZE - 1);
    const rCells = Math.ceil(r / cs);
    const minX = Math.max(0, cx - rCells);
    const maxX = Math.min(GRID_SIZE - 1, cx + rCells);
    const minZ = Math.max(0, cz - rCells);
    const maxZ = Math.min(GRID_SIZE - 1, cz + rCells);

    for (let gz = minZ; gz <= maxZ; gz++) {
      const cellZ = (gz + 0.5) * cs;
      const dz = cellZ - wz;
      const dz2 = dz * dz;
      const row = gz * GRID_SIZE;
      for (let gx = minX; gx <= maxX; gx++) {
        const cellX = (gx + 0.5) * cs;
        const dx = cellX - wx;
        const d2 = dx * dx + dz2;
        if (d2 > r2) continue;
        const v = peakValue * Math.exp(-d2 * invTwoSigma2);
        if (maxMode) {
          if (v > layer[row + gx]) layer[row + gx] = v;
        } else {
          layer[row + gx] += v;
        }
      }
    }
  }

  _addGaussian(layer: Float32Array, wx: number, wz: number, peakValue: number, radiusWorld: number): void {
    this._applyGaussian(layer, wx, wz, peakValue, radiusWorld, 0.48, false);
  }

  _stampMaxGaussian(layer: Float32Array, wx: number, wz: number, peakValue: number, radiusWorld: number): void {
    this._applyGaussian(layer, wx, wz, peakValue, radiusWorld, 0.5, true);
  }

  _forEachNeighborCell(
    gx: number,
    gz: number,
    radius: number,
    visitor: (nx: number, nz: number, nIdx: number, dx: number, dz: number) => void
  ): void {
    for (let dz = -radius; dz <= radius; dz++) {
      const nz = gz + dz;
      if (nz < 0 || nz >= GRID_SIZE) continue;
      const row = nz * GRID_SIZE;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= GRID_SIZE) continue;
        visitor(nx, nz, row + nx, dx, dz);
      }
    }
  }

  _forEachGridCell(visitor: (gx: number, gz: number, idx: number, wx: number, wz: number) => void): void {
    const cs = this.cellSize;
    for (let gz = 0; gz < GRID_SIZE; gz++) {
      const wz = (gz + 0.5) * cs;
      const row = gz * GRID_SIZE;
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        visitor(gx, gz, row + gx, (gx + 0.5) * cs, wz);
      }
    }
  }

  _stampDamageEvents(
    layer: Float32Array,
    dmgEvents: DamageAlertEvent[] | undefined,
    now: number,
    severityMult: number,
    radius: number
  ): void {
    if (!Array.isArray(dmgEvents)) return;
    for (let i = 0; i < dmgEvents.length; i++) {
      const ev = dmgEvents[i];
      if (!ev) continue;
      const age = Math.max(0, now - (ev.time ?? now));
      const recency = clamp(1.0 - age / 8.0, 0.1, 1.0);
      this._addGaussian(layer, ev.x, ev.z, (ev.severity || 1.5) * severityMult * recency, radius);
    }
  }

  _buildFallbackCell(wx: number, wz: number): InfluenceWorldCell & { threat: number; control: number } {
    const fallbackCell = this.worldToCell(wx, wz);
    const fallbackPos = this.cellToWorld(fallbackCell.gx, fallbackCell.gz);
    return {
      ...fallbackPos,
      ...fallbackCell,
      threat: this.sample('threat', fallbackPos.wx, fallbackPos.wz),
      control: this.sample('control', fallbackPos.wx, fallbackPos.wz),
    };
  }

  _computeRelayAdjacency(wx: number, wz: number, closePenalty: number, nearRadius: number, nearBonus: number): number {
    const relays = this._lastKnownRelays;
    if (!Array.isArray(relays)) return 0;
    let relayAdj = 0;
    for (let ri = 0; ri < relays.length; ri++) {
      const r = relays[ri];
      if (!r) continue;
      const dr = Math.hypot(wx - r.x, wz - r.z);
      if (dr < 5.5) relayAdj -= closePenalty;
      else if (dr <= nearRadius) relayAdj += nearBonus;
    }
    return relayAdj;
  }

  _computeBuildingOccupancyPenalty(wx: number, wz: number, penalty: number): number {
    const bGrid = this._lastBuildingGrid;
    if (!bGrid) return 0;
    const mapSize = this._lastMapSize || MAP_SIZE;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapSize - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapSize - 1);
    return bGrid[tz * mapSize + tx] !== 0 ? penalty : 0;
  }

  _refreshTerrainCache(sim: AISimulationLike | null | undefined): void {
    const map = sim?.map ?? null;
    if (this._cachedMap === map && this._cachedWorldSize === this.worldSize) return;
    this._cachedMap = map;
    this._cachedWorldSize = this.worldSize;
    this._crossingSig = '__reset__';

    if (!map || !map.biomes) {
      this._baseWalkable.fill(1.0);
      this._walkable.fill(1.0);
      this._hoverWalkable.fill(1.0);
      this._waterEdge.fill(0.0);
      this._computeHighGroundLayer(map as MapElevationLike | null);
      return;
    }

    const mapSize = map.size || MAP_SIZE;
    const cs = this.cellSize;
    const biomes = map.biomes;
    const walkGrid = map.walkGrid;
    const controllers = sim?.aiControllers?.length ?? 0;
    const prior = controllers > 1 ? terrainAnalyses.get(map) : undefined;
    if (
      prior &&
      prior.worldSize === this.worldSize &&
      prior.mapSize === mapSize &&
      matchesGrid(prior.biomes, biomes) &&
      walkGrid &&
      matchesGrid(prior.walkGrid, walkGrid)
    ) {
      this._baseWalkable.set(prior.ground);
      this._walkable.set(prior.ground);
      this._hoverWalkable.set(prior.hover);
      this._waterEdge.set(prior.edge);
      this._computeHighGroundLayer(map as MapElevationLike, prior);
      // Release the extra copy after the other controllers have initialized.
      if (--prior.remaining === 0) terrainAnalyses.delete(map);
      return;
    }

    for (let gz = 0; gz < GRID_SIZE; gz++) {
      const wz0 = gz * cs;
      const wz1 = (gz + 1) * cs;
      const tz0 = clamp(Math.floor(wz0 / TILE_SIZE), 0, mapSize - 1);
      const tz1 = clamp(Math.ceil(wz1 / TILE_SIZE) - 1, tz0, mapSize - 1);

      for (let gx = 0; gx < GRID_SIZE; gx++) {
        const wx0 = gx * cs;
        const wx1 = (gx + 1) * cs;
        const tx0 = clamp(Math.floor(wx0 / TILE_SIZE), 0, mapSize - 1);
        const tx1 = clamp(Math.ceil(wx1 / TILE_SIZE) - 1, tx0, mapSize - 1);

        let total = 0;
        let groundOk = 0;
        let hoverOk = 0;
        let waterHits = 0;

        for (let tz = tz0; tz <= tz1; tz++) {
          const row = tz * mapSize;
          for (let tx = tx0; tx <= tx1; tx++) {
            total++;
            const idx = row + tx;
            const b = biomes[idx];
            const wg = walkGrid ? walkGrid[idx] === 1 : true;
            if (b !== BIOME.CLIFF && b !== BIOME.SEEP && b !== BIOME.WATER && wg) {
              groundOk++;
            }
            if (
              b !== BIOME.CLIFF &&
              (wg || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.SEEP || b === BIOME.RAMP)
            ) {
              hoverOk++;
            }
            if (b === BIOME.WATER || b === BIOME.FORD) {
              waterHits++;
            }
          }
        }

        const cIdx = gz * GRID_SIZE + gx;
        this._walkable[cIdx] = total > 0 ? groundOk / total : 1.0;
        this._hoverWalkable[cIdx] = total > 0 ? hoverOk / total : 1.0;
        this._waterEdge[cIdx] = total > 0 && waterHits > 0 ? clamp(0.65 + (waterHits / total) * 0.35, 0, 1) : 0;
      }
    }

    // Spread shoreline bonus to immediate neighbors of water/ford cells
    const edgeCopy = new Float32Array(this._waterEdge);
    for (let gz = 0; gz < GRID_SIZE; gz++) {
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        const idx = gz * GRID_SIZE + gx;
        if (edgeCopy[idx] > 0 || this._hoverWalkable[idx] <= 0.1) continue;
        let maxN = 0;
        this._forEachNeighborCell(gx, gz, 1, (_nx, _nz, nIdx) => {
          const nv = edgeCopy[nIdx];
          if (nv > maxN) maxN = nv;
        });
        if (maxN > 0) {
          this._waterEdge[idx] = maxN * 0.7;
        }
      }
    }
    this._baseWalkable.set(this._walkable);
    this._computeHighGroundLayer(map as MapElevationLike);
    if (walkGrid && controllers > 1) {
      terrainAnalyses.set(map, {
        remaining: controllers - 1,
        mapSize,
        worldSize: this.worldSize,
        biomes: new Uint8Array(biomes),
        walkGrid: new Uint8Array(walkGrid),
        ground: this._baseWalkable.slice(),
        hover: this._hoverWalkable.slice(),
        edge: this._waterEdge.slice(),
        elevation: this._cellElev.slice(),
        highGround: this.highGround.slice(),
      });
    }
  }

  _computeHighGroundLayer(map: MapElevationLike | null | undefined, prior?: TerrainAnalysis): void {
    this._cellElev.fill(0);
    this.highGround.fill(0);
    if (!map) return;
    const hasGetter = typeof map.getHeightAtWorld === 'function';
    const heights = map.heights;
    if (!hasGetter && !heights) return;

    const mapSize = map.size || MAP_SIZE;
    this._forEachGridCell((_gx, _gz, idx, wx, wz) => {
      let elev = 0;
      if (hasGetter) {
        const sampled = map.getHeightAtWorld!(wx, wz);
        elev = Number.isFinite(sampled) ? sampled : 0;
      } else if (heights) {
        const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapSize - 1);
        const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapSize - 1);
        const sampled = heights[tz * mapSize + tx];
        elev = Number.isFinite(sampled) ? sampled : 0;
      }
      this._cellElev[idx] = elev;
    });

    // The sampling function can reflect elevation changes independently of
    // the walk grid. Only skip the neighborhood pass for identical samples.
    if (prior && matchesGrid(prior.elevation, this._cellElev)) {
      this.highGround.set(prior.highGround);
      return;
    }

    this._forEachGridCell((gx, gz, idx) => {
      if (this._baseWalkable[idx] < 0.25) {
        this.highGround[idx] = 0;
        return;
      }
      const elev = this._cellElev[idx];
      let minNeighbor = Infinity;
      let sumNeighbor = 0;
      let count = 0;
      this._forEachNeighborCell(gx, gz, 2, (_nx, _nz, nIdx, dx, dz) => {
        if (dx === 0 && dz === 0) return;
        const ne = this._cellElev[nIdx];
        if (ne < minNeighbor) minNeighbor = ne;
        sumNeighbor += ne;
        count++;
      });
      if (count === 0) return;
      const avgNeighbor = sumNeighbor / count;
      const deltaMin = elev - minNeighbor;
      const deltaAvg = elev - avgNeighbor;
      if (deltaMin >= HIGH_GROUND_MIN_ELEV || deltaAvg >= HIGH_GROUND_MIN_ELEV) {
        const overMin = Math.max(0, deltaMin - HIGH_GROUND_MIN_ELEV);
        const overAvg = Math.max(0, deltaAvg);
        this.highGround[idx] = clamp(1.0 + overMin * 0.5 + overAvg * 0.65, 1.0, 4.0);
      }
    });
  }

  _isCellExplored(wx: number, wz: number): boolean {
    const fog = this._lastFog;
    if (!fog) return true;
    if (typeof fog.isWorldExplored === 'function') {
      return Boolean(fog.isWorldExplored(wx, wz));
    }
    if (typeof fog.isExplored === 'function') {
      const mapSize = this._lastMapSize || MAP_SIZE;
      const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapSize - 1);
      const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapSize - 1);
      return Boolean(fog.isExplored(tx, tz));
    }
    return true;
  }

  _applyCrossingWalkability(
    sim: AISimulationLike | null | undefined,
    snap: Partial<AIPerceptionSnapshot> | null | undefined
  ): void {
    const bridges = snap?.knownBridges;
    const chokes = snap?.knownChokes;
    const bLen = Array.isArray(bridges) ? bridges.length : 0;
    const cLen = Array.isArray(chokes) ? chokes.length : 0;
    let sig = `${bLen}|${cLen}`;
    if (bridges) {
      for (let i = 0; i < bridges.length; i++) {
        sig += `;b${bridges[i].id}:${bridges[i].state}`;
      }
    }
    if (chokes) {
      for (let i = 0; i < chokes.length; i++) {
        sig += `;c${chokes[i].id}:${chokes[i].state}`;
      }
    }
    if (sig === this._crossingSig) return;
    this._crossingSig = sig;
    this._walkable.set(this._baseWalkable);

    const cs = this.cellSize || 1;
    const setAreaWalkable = (wx: number, wz: number, radiusWorld: number, blocked: boolean): void => {
      const rCells = Math.max(0, Math.floor(radiusWorld / cs));
      const { gx: cx, gz: cz } = this.worldToCell(wx, wz);
      for (let dz = -rCells; dz <= rCells; dz++) {
        const gz = cz + dz;
        if (gz < 0 || gz >= GRID_SIZE) continue;
        for (let dx = -rCells; dx <= rCells; dx++) {
          const gx = cx + dx;
          if (gx < 0 || gx >= GRID_SIZE) continue;
          const idx = gz * GRID_SIZE + gx;
          if (blocked) {
            this._walkable[idx] = 0;
          } else if (this._walkable[idx] < 0.85) {
            this._walkable[idx] = 0.85;
          }
        }
      }
    };

    const rawBridges = sim?.worldMechanics?.bridges as
      | Array<{ id?: number | string; tiles?: Array<{ tx?: number; tz?: number; idx?: number }> }>
      | undefined;
    if (bridges) {
      for (let i = 0; i < bridges.length; i++) {
        const br = bridges[i];
        if (!br) continue;
        const blocked = br.state === 'destroyed';
        const meta = Array.isArray(rawBridges) ? rawBridges.find((item) => item && item.id === br.id) : undefined;
        if (meta && Array.isArray(meta.tiles) && meta.tiles.length > 0) {
          for (let ti = 0; ti < meta.tiles.length; ti++) {
            const t = meta.tiles[ti];
            const tx = t.tx ?? (t.idx !== undefined ? t.idx % (sim?.map?.size || MAP_SIZE) : 0);
            const tz = t.tz ?? (t.idx !== undefined ? Math.floor(t.idx / (sim?.map?.size || MAP_SIZE)) : 0);
            const { gx, gz } = this.worldToCell((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE);
            const cIdx = gz * GRID_SIZE + gx;
            if (blocked) this._walkable[cIdx] = 0;
            else if (this._walkable[cIdx] < 0.85) this._walkable[cIdx] = 0.85;
          }
        } else {
          setAreaWalkable(br.x, br.z, 4.0, blocked);
        }
      }
    }

    if (chokes) {
      for (let i = 0; i < chokes.length; i++) {
        const ch = chokes[i];
        if (!ch) continue;
        setAreaWalkable(ch.x, ch.z, 3.5, ch.state === 'collapsed');
      }
    }
  }

  update(
    sim: AISimulationLike | null | undefined,
    teamId: number,
    perceptionSnapshot: Partial<AIPerceptionSnapshot> | null | undefined,
    force = false
  ): boolean {
    if (this._autoWorldSize && sim?.map?.size) {
      this.worldSize = sim.map.size * TILE_SIZE;
    }

    const now =
      sim?.time !== undefined && Number.isFinite(sim.time)
        ? sim.time
        : perceptionSnapshot?.time !== undefined && Number.isFinite(perceptionSnapshot.time)
          ? perceptionSnapshot.time
          : 0;

    if (!force && this._hasUpdated && now >= this._lastUpdateTime && now - this._lastUpdateTime < this.updateInterval) {
      return false;
    }

    this._lastUpdateTime = now;
    this._hasUpdated = true;

    this.threat.fill(0);
    this.control.fill(0);
    this.vulnerability.fill(0);
    this.resource.fill(0);
    this.flankCorridor.fill(0);
    this.cover.fill(0);
    this._friendlyMask.fill(0);

    this._refreshTerrainCache(sim);
    this._applyCrossingWalkability(sim, perceptionSnapshot);
    this._lastKnownRelays = perceptionSnapshot?.knownRelays ?? null;
    this._lastOasisPings = perceptionSnapshot?.nomadicIntel?.knownOasisPings ?? null;
    this._lastFog = perceptionSnapshot?.fog ?? null;
    this._lastBuildingGrid = sim?.pathfinder?.buildingGrid ?? null;
    this._lastMapSize = sim?.map?.size || MAP_SIZE;

    if (!perceptionSnapshot) return true;

    // 1. Threat layer (strictly from perceptionSnapshot)
    const enemyUnitsCol = perceptionSnapshot.knownEnemyUnits;
    const enemyHarvs = this._enemyHarvsBuf;
    enemyHarvs.length = 0;
    if (enemyUnitsCol) {
      const iter = Array.isArray(enemyUnitsCol)
        ? enemyUnitsCol
        : enemyUnitsCol instanceof Map
          ? enemyUnitsCol.values()
          : (enemyUnitsCol as Iterable<KnownEnemyUnit>);
      for (const u of iter) {
        if (!u) continue;
        const age = Math.max(0, now - (u.lastSeen ?? now));
        const decay = clamp(1.0 - age / 18.0, 0.2, 1.0);
        const baseVal = Number.isFinite(u.threatValue)
          ? u.threatValue
          : 2.0 * (u.inCover ? 1 / clamp(u.coverDamageMult || 0.78, 0.35, 0.99) : 1.0);
        const val = baseVal * decay;
        const rad = u.flying ? 18 : 14;
        this._addGaussian(this.threat, u.x, u.z, val, rad);
        if (u.isHarvester || u.type === 'harvester') {
          enemyHarvs.push(u);
        }
      }
    }

    const enemyBuildingsCol = perceptionSnapshot.knownEnemyBuildings;
    if (enemyBuildingsCol) {
      const iter = Array.isArray(enemyBuildingsCol)
        ? enemyBuildingsCol
        : enemyBuildingsCol instanceof Map
          ? enemyBuildingsCol.values()
          : (enemyBuildingsCol as Iterable<AIBuildingState & { isDefense?: boolean }>);
      for (const b of iter) {
        if (!b) continue;
        const def = BUILDINGS[b.type];
        const baseThreat = ENEMY_BUILDING_THREAT[b.type] ?? (b.isDefense ? 6.5 : 1.5);
        const rad = def?.weapon?.range ? def.weapon.range + 4.5 : b.isDefense ? 17 : 12;
        this._addGaussian(this.threat, b.x, b.z, baseThreat, rad);
      }
    }

    const dmgEvents = perceptionSnapshot.recentDamageEvents;
    this._stampDamageEvents(this.threat, dmgEvents, now, 1.8, 12);

    const neutralGuardsCol = perceptionSnapshot.knownNeutralGuards;
    if (neutralGuardsCol) {
      const iter = Array.isArray(neutralGuardsCol)
        ? neutralGuardsCol
        : neutralGuardsCol instanceof Map
          ? neutralGuardsCol.values()
          : (neutralGuardsCol as Iterable<{ x: number; z: number; hp?: number }>);
      for (const g of iter) {
        if (!g || (g.hp !== undefined && g.hp <= 0)) continue;
        this._addGaussian(this.threat, g.x, g.z, 6.5, 16);
      }
    }

    // 2. Control & friendly presence mask (strictly from perceptionSnapshot)
    const myUnits = perceptionSnapshot.myUnits || [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      if (isSupportVehicle(u.type)) continue;
      const isHarv = u.type === 'harvester';
      const def = UNITS[u.type];
      const maxHp = Math.max(1, u.maxHp || def?.hp || 100);
      const hpFrac = clamp((u.hp ?? maxHp) / maxHp, 0, 1);
      const strength = isHarv
        ? 1.0
        : clamp(((def?.cost || 240) + (def?.alloyCost || 0) * 1.5) / 240, 1.0, 11.0) * (0.5 + 0.5 * hpFrac);
      this._addGaussian(this.control, u.x, u.z, strength, isHarv ? 8 : 14);
      if (isHarv) {
        this._stampMaxGaussian(this._friendlyMask, u.x, u.z, 1.25, 11);
      }
    }

    const myBuildings = perceptionSnapshot.myBuildings || [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const def = BUILDINGS[b.type];
      const ctrl = FRIENDLY_BUILDING_CONTROL[b.type] ?? 3.0;
      const rad = def?.weapon?.range ? def.weapon.range + 4 : b.type === 'yard' ? 20 : 12;
      this._addGaussian(this.control, b.x, b.z, ctrl, rad);

      const maskWeight =
        b.type === 'yard' ? 1.5 : b.type === 'refinery' || b.type === 'tech' || b.type === 'factory' ? 1.3 : 1.0;
      this._stampMaxGaussian(this._friendlyMask, b.x, b.z, maskWeight, 13);
    }

    // 3. Vulnerability layer: max(0, threat - control) on friendly assets + recent damage alerts
    const N = GRID_SIZE * GRID_SIZE;
    for (let i = 0; i < N; i++) {
      const net = Math.max(0, this.threat[i] - this.control[i]);
      if (net > 0 && this._friendlyMask[i] > 0) {
        this.vulnerability[i] = net * this._friendlyMask[i];
      }
    }

    this._stampDamageEvents(this.vulnerability, dmgEvents, now, 5.5, 16);

    if (perceptionSnapshot.underAttack && perceptionSnapshot.baseThreatPos) {
      const bp = perceptionSnapshot.baseThreatPos;
      this._addGaussian(this.vulnerability, bp.x, bp.z, 8.0, 16);
    }

    // 4. Resource layer (explored crystals + Relays + Geo-Vents + unlocked Caches + Relics)
    this._populateResourceLayer(sim, teamId, perceptionSnapshot, myBuildings);

    // 5. Flank corridor layer (traversable off-main-lane paths, low threat, water/ford edge bonus)
    this._populateFlankLayer(sim, teamId, perceptionSnapshot, myBuildings, enemyHarvs);

    // 6. Cover layer (strictly from FoW-gated perceptionSnapshot.knownCoverFields + sceneRules)
    this._populateCoverLayer(sim, perceptionSnapshot);

    return true;
  }

  _populateResourceLayer(
    sim: AISimulationLike | null | undefined,
    teamId: number,
    snap: Partial<AIPerceptionSnapshot>,
    myBuildings: AIBuildingState[]
  ): void {
    const fog = snap.fog || null;
    const cs = sim?.crystalSim as
      | (AISimulationLike['crystalSim'] & { activeCrystalTiles?: Int32Array; activeCrystalCount?: number })
      | undefined;
    const cellSz = this.cellSize || 1;
    const invCellSz = 1.0 / cellSz;
    this._crystalGrid.fill(0);
    this._scrapGrid.fill(0);
    if (cs && cs.amount && cs.variant) {
      const mapSize = sim?.map?.size || MAP_SIZE;
      const amt = cs.amount;
      const variant = cs.variant;
      const hasIsExplored = Boolean(fog && typeof fog.isExplored === 'function');
      const hasIsWorldExplored = Boolean(fog && typeof fog.isWorldExplored === 'function');
      const isTileExplored = (tx: number, tz: number, wx: number, wz: number): boolean =>
        hasIsExplored
          ? Boolean(fog!.isExplored!(tx, tz))
          : hasIsWorldExplored
            ? Boolean(fog!.isWorldExplored!(wx, wz))
            : false;
      const useActive = Boolean(
        cs.activeCrystalTiles && cs.activeCrystalCount !== undefined && cs.activeCrystalCount >= 0
      );

      const accumulateCrystalTile = (tx: number, tz: number, idx: number, wx: number, wz: number): void => {
        const a = amt[idx];
        if (a <= 0) return;
        const v = variant[idx];
        if (v <= 0) return;

        if (fog) {
          if (!isTileExplored(tx, tz, wx, wz)) return;
        } else {
          let nearHome = false;
          for (let bi = 0; bi < myBuildings.length; bi++) {
            const dx = wx - myBuildings[bi].x;
            const dz = wz - myBuildings[bi].z;
            if (dx * dx + dz * dz <= 24 * 24) {
              nearHome = true;
              break;
            }
          }
          if (!nearHome) return;
        }

        const gx = clamp(Math.floor(wx * invCellSz), 0, GRID_SIZE - 1);
        const gz = clamp(Math.floor(wz * invCellSz), 0, GRID_SIZE - 1);
        const val = (a / getCrystalMaxAmount(v)) * getCrystalValue(v);
        this._crystalGrid[gz * GRID_SIZE + gx] += val * 0.45;
      };

      if (useActive) {
        const activeTiles = cs.activeCrystalTiles!;
        const activeCount = cs.activeCrystalCount!;
        for (let k = 0; k < activeCount; k++) {
          const idx = activeTiles[k];
          const tx = idx % mapSize;
          const tz = (idx - tx) / mapSize;
          accumulateCrystalTile(tx, tz, idx, (tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE);
        }
      } else {
        forEachMapTile(mapSize, accumulateCrystalTile);
      }

      // Smooth crystal clusters across neighboring cells for continuous gradients
      for (let gz = 0; gz < GRID_SIZE; gz++) {
        const wz = (gz + 0.5) * cellSz;
        const rowOff = gz * GRID_SIZE;
        for (let gx = 0; gx < GRID_SIZE; gx++) {
          const val = this._crystalGrid[rowOff + gx];
          if (val <= 0.1) continue;
          const wx = (gx + 0.5) * cellSz;
          this._addGaussian(this.resource, wx, wz, Math.min(28, val), 10);
        }
      }
    }

    const relays = snap.knownRelays;
    if (Array.isArray(relays)) {
      for (let i = 0; i < relays.length; i++) {
        const r = relays[i];
        if (!r) continue;
        const w = r.owner === teamId ? 5.0 : r.owner < 0 ? 18.0 : 12.0;
        this._addGaussian(this.resource, r.x, r.z, w, 14);
      }
    }

    const vents = snap.knownGeoVents;
    if (Array.isArray(vents)) {
      for (let i = 0; i < vents.length; i++) {
        const v = vents[i];
        if (!v) continue;
        const untapped = (v.tappedByTeam ?? -1) < 0 && !v.suppressed;
        this._addGaussian(this.resource, v.x, v.z, untapped ? 20.0 : 4.0, 12);
      }
    }

    const caches = snap.knownCaches;
    if (Array.isArray(caches)) {
      for (let i = 0; i < caches.length; i++) {
        const c = caches[i];
        if (!c || c.collected) continue;
        this._addGaussian(this.resource, c.x, c.z, 14.0, 10);
      }
    }

    const vaults = snap.knownVaults;
    if (Array.isArray(vaults)) {
      for (let i = 0; i < vaults.length; i++) {
        const v = vaults[i];
        if (!v || v.cracked) continue;
        this._addGaussian(this.resource, v.x, v.z, v.unlocked ? 18.0 : 8.0, 10);
      }
    }

    const expRelics = snap.exposedRelics;
    if (Array.isArray(expRelics)) {
      for (let i = 0; i < expRelics.length; i++) {
        const r = expRelics[i];
        if (r && r.carrierId == null && r.socketBuildingId == null) {
          this._addGaussian(this.resource, r.x, r.z, 22.0, 11);
        }
      }
    }
    const visRelics = snap.visibleRelics;
    if (Array.isArray(visRelics)) {
      for (let i = 0; i < visRelics.length; i++) {
        const r = visRelics[i];
        if (!r || r.carrierId != null || r.socketBuildingId != null) continue;
        let dup = false;
        if (Array.isArray(expRelics)) {
          for (let j = 0; j < expRelics.length; j++) {
            if (expRelics[j]?.id === r.id) {
              dup = true;
              break;
            }
          }
        }
        if (!dup) this._addGaussian(this.resource, r.x, r.z, 22.0, 11);
      }
    }

    const landmarks = snap.knownLandmarks;
    if (Array.isArray(landmarks)) {
      const sceneRulesOn = sim?.mutators?.sceneRules !== false;
      const ts = sim?.teams?.[teamId];
      const lowPower = Boolean(ts?.lowPower) || (ts?.powerProduced ?? 0) < (ts?.powerConsumed ?? 0) + 35;
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        if (!lm || lm.owner === teamId) continue;
        if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) continue;
        const val =
          lm.type === 'substation' || lm.type === 'geo_reactor'
            ? lowPower
              ? 22.0
              : 13.0
            : lm.type === 'watch_post' || lm.type === 'overwatch_spire'
              ? 12.0
              : 10.0;
        this._addGaussian(this.resource, lm.x, lm.z, val, 11);
      }
    }

    const sacredSites = snap.knownSacredSites;
    if (Array.isArray(sacredSites)) {
      for (let i = 0; i < sacredSites.length; i++) {
        const s = sacredSites[i];
        if (!s) continue;
        const ownedByAlly = s.owner === teamId || (s.owner >= 0 && Boolean(sim?.isAllyTeam?.(teamId, s.owner)));
        this._addGaussian(this.resource, s.x, s.z, ownedByAlly ? 5.0 : 20.0, 12);
      }
    }

    const waystations = snap.knownWaystations;
    if (Array.isArray(waystations)) {
      for (let i = 0; i < waystations.length; i++) {
        const ws = waystations[i];
        if (!ws) continue;
        const ownedByAlly = ws.owner === teamId || (ws.owner >= 0 && Boolean(sim?.isAllyTeam?.(teamId, ws.owner)));
        this._addGaussian(this.resource, ws.x, ws.z, ownedByAlly ? 4.5 : 17.0, 11);
      }
    }

    const cargoDrops = snap.knownCargoDrops;
    if (Array.isArray(cargoDrops)) {
      for (let i = 0; i < cargoDrops.length; i++) {
        const cd = cargoDrops[i];
        if (!cd) continue;
        this._addGaussian(this.resource, cd.x, cd.z, 14.0, 9);
      }
    }

    const scrapFields = snap.knownScrapFields;
    if (Array.isArray(scrapFields)) {
      for (let i = 0; i < scrapFields.length; i++) {
        const sf = scrapFields[i];
        if (!sf || sf.amount <= 0) continue;
        const w = clamp(sf.amount / 45, 6.0, 16.0);
        const gx = clamp(Math.floor(sf.x * invCellSz), 0, GRID_SIZE - 1);
        const gz = clamp(Math.floor(sf.z * invCellSz), 0, GRID_SIZE - 1);
        this._scrapGrid[gz * GRID_SIZE + gx] += w;
        this._addGaussian(this.resource, sf.x, sf.z, w, 10);
      }
    }
  }

  private _flankGeometry(homeX: number, homeZ: number, targetX: number, targetZ: number): FlankGeometry {
    const cellSize = this.cellSize;
    let geometry = flankGeometry.get(this);
    if (
      geometry &&
      geometry.homeX === homeX &&
      geometry.homeZ === homeZ &&
      geometry.targetX === targetX &&
      geometry.targetZ === targetZ &&
      geometry.cellSize === cellSize
    )
      return geometry;
    if (!geometry) {
      const count = GRID_SIZE * GRID_SIZE;
      geometry = {
        homeX,
        homeZ,
        targetX,
        targetZ,
        cellSize,
        offLane: new Float64Array(count),
        forwardArc: new Float64Array(count),
        nearTarget: new Uint8Array(count),
      };
      flankGeometry.set(this, geometry);
    } else {
      geometry.homeX = homeX;
      geometry.homeZ = homeZ;
      geometry.targetX = targetX;
      geometry.targetZ = targetZ;
      geometry.cellSize = cellSize;
    }
    const laneDx = targetX - homeX;
    const laneDz = targetZ - homeZ;
    const laneLen2 = laneDx * laneDx + laneDz * laneDz || 1;

    this._forEachGridCell((_gx, _gz, idx, wx, wz) => {
      const t = clamp(((wx - homeX) * laneDx + (wz - homeZ) * laneDz) / laneLen2, 0, 1);
      const projX = homeX + laneDx * t;
      const projZ = homeZ + laneDz * t;
      const perpDist = Math.hypot(wx - projX, wz - projZ);

      // Favor off-main-lane bands (20..80 units off centerline) in the forward half
      geometry.offLane[idx] = clamp((perpDist - 8) / 28, 0, 1.35);
      geometry.forwardArc[idx] = t > 0.1 && t < 0.96 ? 0.45 + 0.55 * Math.sin(t * Math.PI) : 0.25;
      const distance = Math.hypot(wx - targetX, wz - targetZ);
      geometry.nearTarget[idx] = distance >= 18 && distance <= 56 ? 1 : 0;
    });
    return geometry;
  }

  _populateFlankLayer(
    sim: AISimulationLike | null | undefined,
    teamId: number,
    snap: Partial<AIPerceptionSnapshot>,
    myBuildings: AIBuildingState[],
    enemyHarvs: KnownEnemyUnit[]
  ): void {
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    let homeX = this.worldSize * 0.2;
    let homeZ = this.worldSize * 0.2;
    if (yard) {
      homeX = yard.x;
      homeZ = yard.z;
    } else if (sim?.map?.spawns?.[teamId]) {
      const sp = sim.map.spawns[teamId];
      homeX = sp.x !== undefined && Number.isFinite(sp.x) ? sp.x : ((sp.tx ?? 0) + 0.5) * TILE_SIZE;
      homeZ = sp.z !== undefined && Number.isFinite(sp.z) ? sp.z : ((sp.tz ?? 0) + 0.5) * TILE_SIZE;
    }

    const bases = snap.inferredEnemyBases;
    const spawns = snap.inferredEnemySpawns;
    const primaryTarget = (Array.isArray(bases) && bases[0]) ||
      (Array.isArray(spawns) && spawns[0]) || { x: this.worldSize - homeX, z: this.worldSize - homeZ };

    const { offLane, forwardArc, nearTarget } = this._flankGeometry(homeX, homeZ, primaryTarget.x, primaryTarget.z);
    const cs = this.cellSize;
    for (let idx = 0; idx < this.flankCorridor.length; idx++) {
      const trav = Math.max(this._walkable[idx], this._hoverWalkable[idx] * 0.9);
      if (trav <= 0.08) continue;
      const lowThreat = 1.0 / (1.0 + this.threat[idx] * 0.45);

      // Bonus near enemy expansion / harvester routes or resource pockets in forward half
      let routeBonus = 1.0 + Math.min(0.45, this.resource[idx] * 0.02);
      if (nearTarget[idx]) routeBonus += 0.35;
      if (enemyHarvs.length) {
        const wx = ((idx % GRID_SIZE) + 0.5) * cs;
        const wz = (Math.floor(idx / GRID_SIZE) + 0.5) * cs;
        for (let hi = 0; hi < enemyHarvs.length; hi++) {
          const dx = wx - enemyHarvs[hi].x;
          const dz = wz - enemyHarvs[hi].z;
          if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
          const dh = Math.hypot(dx, dz);
          if (dh >= 10 && dh <= 40) {
            routeBonus += 0.45;
            break;
          }
        }
      }
      // Water/ford edge boost for hover Skimmers
      const waterBonus = 1.0 + this._waterEdge[idx] * 0.65;

      const score = trav * offLane[idx] * forwardArc[idx] * lowThreat * routeBonus * waterBonus * 6.0;
      this.flankCorridor[idx] = Number.isFinite(score) ? score : 0;
    }
  }

  _populateCoverLayer(sim: AISimulationLike | null | undefined, snap: Partial<AIPerceptionSnapshot>): void {
    if (sim?.mutators?.sceneRules === false) return;
    const knownCover = snap.knownCoverFields;
    if (!Array.isArray(knownCover) || knownCover.length === 0) return;
    for (let i = 0; i < knownCover.length; i++) {
      const cf = knownCover[i];
      if (!cf || !(cf.radius > 0)) continue;
      const reduction = 1 - clamp(cf.damageMult || 0.78, 0.35, 0.99);
      const strength = Math.max(1.5, reduction * 20.0);
      this._addGaussian(this.cover, cf.x, cf.z, strength, Math.max(4, cf.radius));
    }
  }

  findSafestTile(wx: number, wz: number, minRadius = 0, maxRadius = 40): SafestTileResult {
    const cx = Number.isFinite(wx) ? wx : this.worldSize * 0.5;
    const cz = Number.isFinite(wz) ? wz : this.worldSize * 0.5;
    let best: SafestTileResult | null = null;
    let bestScore = -Infinity;

    this._forEachCellInRing(cx, cz, minRadius, maxRadius, 0.25, (gx, gz, idx, cellWx, cellWz, dist) => {
      const threat = this.threat[idx];
      const control = this.control[idx];
      const score = control * 0.45 - threat * 1.6 - dist * 0.02;
      if (score > bestScore) {
        bestScore = score;
        best = { wx: cellWx, wz: cellWz, x: cellWx, z: cellWz, gx, gz, threat, control, score };
      }
    });

    if (best) return best;
    return { ...this._buildFallbackCell(cx, cz), score: 0 };
  }

  /** Compare the last approach to a countdown building, including both
   * sides of the turn. An apparently safe tile behind the base can still
   * send the squad straight through its defenses. */
  findCountdownApproach(
    from: { x: number; z: number },
    target: { x: number; z: number },
    secondsLeft: number
  ): { x: number; z: number } | null {
    const direct = Math.hypot(target.x - from.x, target.z - from.z);
    const allowance = Math.min(54, secondsLeft);
    if (direct < 72 || allowance < 10) return null;
    let best: { x: number; z: number } | null = null;
    let lowest = Infinity;
    this._forEachGridCell((_gx, _gz, idx, x, z) => {
      if (this._walkable[idx] < 0.5) return;
      const dx = x - target.x,
        dz = z - target.z;
      const radius2 = dx * dx + dz * dz;
      if (radius2 < 46 * 46 || radius2 > 62 * 62) return;
      const extra = Math.hypot(from.x - x, from.z - z) + Math.sqrt(radius2) - direct;
      if (extra > allowance || extra >= lowest) return;
      let risk = this.threat[idx];
      for (const fraction of [0.25, 0.5, 0.75]) {
        risk += this.sample('threat', target.x + dx * fraction, target.z + dz * fraction);
        risk += this.sample('threat', x + (from.x - x) * fraction, z + (from.z - z) * fraction);
      }
      const cost = extra + 2 * risk;
      if (cost < lowest) {
        lowest = cost;
        best = { x, z };
      }
    });
    return best;
  }

  /** Look for one bend around a defended district earlier in the march.
   * A safe last approach still fails if the road to it runs past multiple
   * forward bases. Use the same fog-limited grid as the assault destination. */
  findMarchDetour(from: { x: number; z: number }, to: { x: number; z: number }, secondsLeft: number) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const distance = Math.hypot(dx, dz);
    const allowance = Math.min(78, (secondsLeft - 32) * 3.2 - distance - 46);
    if (distance < 85 || allowance < 12) return null;
    const risk = (ax: number, az: number, bx: number, bz: number) => {
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / this.cellSize);
      let sum = 0;
      for (let j = 1; j <= steps; j++) {
        const x = ax + ((bx - ax) * j) / steps;
        const z = az + ((bz - az) * j) / steps;
        sum += Math.max(0, this.sample('threat', x, z) - 1);
      }
      return sum;
    };
    let best: { x: number; z: number } | null = null;
    let lowest = 2.5 * risk(from.x, from.z, to.x, to.z) - 12;
    if (lowest <= 0) return null;
    for (const fraction of [0.3, 0.55, 0.78]) {
      for (const offset of [-88, -60, -32, 32, 60, 88]) {
        const x = from.x + fraction * dx - (offset * dz) / distance;
        const z = from.z + fraction * dz + (offset * dx) / distance;
        if (x < 8 || z < 8 || x > this.worldSize - 8 || z > this.worldSize - 8) continue;
        const { gx, gz } = this.worldToCell(x, z);
        if (this._walkable[gz * this.gridSize + gx] < 0.65) continue;
        const extra = Math.hypot(from.x - x, from.z - z) + Math.hypot(to.x - x, to.z - z) - distance;
        if (extra > allowance || extra > lowest) continue;
        const cost = extra + 2.5 * (risk(from.x, from.z, x, z) + risk(x, z, to.x, to.z));
        if (cost < lowest) {
          lowest = cost;
          best = { x, z };
        }
      }
    }
    return best;
  }

  findBestAttackEntry(targetX: number, targetZ: number, preferFlank = false, preferCover = false): AttackEntryResult {
    const tx = Number.isFinite(targetX) ? targetX : this.worldSize * 0.5;
    const tz = Number.isFinite(targetZ) ? targetZ : this.worldSize * 0.5;
    const minR2 = 12 * 12;
    const maxR2 = 40 * 40;

    let best: AttackEntryResult | null = null;
    let bestScore = -Infinity;

    this._forEachGridCell((gx, gz, idx, cellWx, cellWz) => {
      const trav = preferFlank ? Math.max(this._walkable[idx], this._hoverWalkable[idx]) : this._walkable[idx];
      if (trav < 0.25) return;

      const dx = cellWx - tx;
      const dz = cellWz - tz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) return;

      const threat = this.threat[idx];
      const control = this.control[idx];
      const flank = this.flankCorridor[idx];
      const cover = this.cover[idx];
      const score =
        (preferFlank ? flank * 2.2 : flank * 0.6) +
        (preferCover ? cover * 1.4 : cover * 0.25) +
        control * 0.4 -
        threat * 1.25;
      if (score > bestScore) {
        bestScore = score;
        best = {
          wx: cellWx,
          wz: cellWz,
          x: cellWx,
          z: cellWz,
          gx,
          gz,
          threat,
          control,
          flankCorridor: flank,
          cover,
          score,
        };
      }
    });

    if (best) return best;
    const fallback = this._buildFallbackCell(tx, tz);
    return {
      ...fallback,
      flankCorridor: this.sample('flankCorridor', fallback.wx, fallback.wz),
      cover: this.sample('cover', fallback.wx, fallback.wz),
      score: 0,
    };
  }

  findBestCoverSpot(refX: number, refZ: number, minRadius = 0, maxRadius = 45): CoverSpotResult | null {
    const cx = Number.isFinite(refX) ? refX : this.worldSize * 0.5;
    const cz = Number.isFinite(refZ) ? refZ : this.worldSize * 0.5;
    const rMin2 = Math.max(0, minRadius) * Math.max(0, minRadius);
    const rMax2 = Math.max(minRadius + this.cellSize, maxRadius) * Math.max(minRadius + this.cellSize, maxRadius);

    let best: CoverSpotResult | null = null;
    let bestScore = -Infinity;

    this._forEachGridCell((gx, gz, idx, wx, wz) => {
      if (this._walkable[idx] < 0.35) return;
      const cover = this.cover[idx];
      if (cover <= 0.1) return;
      const dx = wx - cx;
      const dz = wz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < rMin2 || d2 > rMax2) return;

      const threat = this.threat[idx];
      const control = this.control[idx];
      const score = cover * 2.5 + control * 0.3 - threat * 0.9;
      if (score > bestScore) {
        bestScore = score;
        best = { wx, wz, x: wx, z: wz, gx, gz, cover, threat, control, score };
      }
    });
    return best;
  }

  findBestExpansionSpot(homeX: number, homeZ: number): ExpansionSpotResult {
    const hx = Number.isFinite(homeX) ? homeX : this.worldSize * 0.5;
    const hz = Number.isFinite(homeZ) ? homeZ : this.worldSize * 0.5;
    const minDist = 22;

    const scan = (minWalkable: number): ExpansionSpotResult | null => {
      let best: ExpansionSpotResult | null = null;
      let bestScore = -Infinity;

      this._forEachGridCell((gx, gz, idx, wx, wz) => {
        if (this._walkable[idx] < minWalkable) return;

        const res = this.resource[idx];
        if (res <= 0.1) return;

        const dist = Math.hypot(wx - hx, wz - hz);
        if (dist < minDist) return;

        // Avoid sitting directly on dense crystal veins or Salvage Relay pads where deployMcv fails
        const crystalVal = this._crystalGrid[idx] || 0;
        const relayAdj = this._computeRelayAdjacency(wx, wz, 30, 15.0, 3.5);
        const bldPen = this._computeBuildingOccupancyPenalty(wx, wz, 24);

        const threat = this.threat[idx];
        const control = this.control[idx];
        const score =
          res * 1.6 + control * 0.35 - threat * 1.4 - dist * 0.06 - Math.min(18, crystalVal * 1.1) - bldPen + relayAdj;
        if (score > bestScore) {
          bestScore = score;
          best = { wx, wz, x: wx, z: wz, gx, gz, resource: res, threat, control, score };
        }
      });
      return best;
    };

    const bestOpen = scan(0.7);
    if (bestOpen) return bestOpen;
    const bestFallback = scan(0.35);
    if (bestFallback) return bestFallback;
    return this.findSafestTile(hx, hz, 24, 64);
  }

  /**
   * Scores scouted Oasis/Vitrix/Scrap basins for Nomadic MCV relocation while avoiding heavy threat zones.
   * Returns null when no explored basin meets minimum resource thresholds (so AI scouts first instead of wandering).
   */
  findBestRelocationBasin(
    homeX: number,
    homeZ: number,
    options: { minDist?: number; maxThreat?: number; minResourceScore?: number } = {}
  ): RelocationBasinResult | null {
    const hx = Number.isFinite(homeX) ? homeX : this.worldSize * 0.5;
    const hz = Number.isFinite(homeZ) ? homeZ : this.worldSize * 0.5;
    const minDist = options.minDist ?? 48;
    const maxThreat = options.maxThreat ?? 7.5;
    const minResourceScore = options.minResourceScore ?? 1.2;
    const oasisPings = this._lastOasisPings;
    const fog = this._lastFog;
    const mapSize = this._lastMapSize || MAP_SIZE;
    const hasFogCheck = Boolean(
      fog && (typeof fog.isWorldExplored === 'function' || typeof fog.isExplored === 'function')
    );

    const scan = (minWalkable: number, threatCap: number): RelocationBasinResult | null => {
      let best: RelocationBasinResult | null = null;
      let bestScore = -Infinity;

      this._forEachGridCell((gx, gz, idx, wx, wz) => {
        if (this._walkable[idx] < minWalkable) return;

        // Ensure enough surrounding flat space for a 4x4 Construction Yard + Refinery
        let walkSum = 0;
        let walkCount = 0;
        let maxNeighborThreat = this.threat[idx];
        this._forEachNeighborCell(gx, gz, 1, (_nx, _nz, nIdx) => {
          walkSum += this._walkable[nIdx];
          walkCount++;
          if (this.threat[nIdx] > maxNeighborThreat) maxNeighborThreat = this.threat[nIdx];
        });
        if (walkCount === 0 || walkSum / walkCount < 0.52) return;

        if (hasFogCheck) {
          const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapSize - 1);
          const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapSize - 1);
          const explored =
            typeof fog!.isWorldExplored === 'function'
              ? fog!.isWorldExplored(wx, wz)
              : Boolean(fog!.isExplored?.(tx, tz));
          if (!explored) return;
        }

        const dist = Math.hypot(wx - hx, wz - hz);
        if (dist < minDist) return;

        const threat = Math.max(this.threat[idx], maxNeighborThreat * 0.85);
        if (threat > threatCap) return;

        // Sum scouted Vitrix & Scrap within ~18 world units (~4 grid cells)
        let crystalRichness = 0;
        let scrapRichness = 0;
        this._forEachNeighborCell(gx, gz, 4, (_nx, _nz, nIdx, dx, dz) => {
          const dCells = Math.hypot(dx, dz);
          if (dCells > 4.2) return;
          const wFalloff = 1.0 / (1.0 + dCells * 0.25);
          crystalRichness += (this._crystalGrid[nIdx] || 0) * wFalloff;
          scrapRichness += (this._scrapGrid[nIdx] || 0) * wFalloff;
        });

        const basinRes = crystalRichness + scrapRichness * 0.7;
        if (basinRes < minResourceScore) return;

        let oasisBonus = 0;
        if (Array.isArray(oasisPings)) {
          for (let oi = 0; oi < oasisPings.length; oi++) {
            const op = oasisPings[oi];
            if (!op || !op.explored) continue;
            if (Math.hypot(wx - op.x, wz - op.z) <= 20) {
              oasisBonus = Math.max(oasisBonus, 14.0);
            }
          }
        }

        const crystalOnCell = this._crystalGrid[idx] || 0;
        const relayAdj = this._computeRelayAdjacency(wx, wz, 35, 16.0, 4.0);
        const bldPen = this._computeBuildingOccupancyPenalty(wx, wz, 30);

        const control = this.control[idx];
        const score =
          crystalRichness * 2.2 +
          scrapRichness * 1.4 +
          oasisBonus +
          control * 0.3 -
          threat * 3.8 -
          dist * 0.08 -
          Math.min(20, crystalOnCell * 2.0) -
          bldPen +
          relayAdj;

        if (score > bestScore) {
          bestScore = score;
          best = {
            wx,
            wz,
            x: wx,
            z: wz,
            gx,
            gz,
            resource: this.resource[idx],
            threat,
            control,
            score,
            crystalRichness,
            scrapRichness,
            basinScore: score,
          };
        }
      });
      return best;
    };

    const safeOpen = scan(0.68, maxThreat);
    if (safeOpen) return safeOpen;
    const safeRelaxedWalk = scan(0.45, maxThreat);
    if (safeRelaxedWalk) return safeRelaxedWalk;
    return scan(0.5, maxThreat * 2.0);
  }

  getHomeDefenseHotspot(homeX: number, homeZ: number): DefenseHotspotResult {
    const hx = Number.isFinite(homeX) ? homeX : this.worldSize * 0.5;
    const hz = Number.isFinite(homeZ) ? homeZ : this.worldSize * 0.5;
    const maxR2 = 42 * 42;
    const midX = this.worldSize * 0.5;
    const midZ = this.worldSize * 0.5;

    let best: DefenseHotspotResult | null = null;
    let bestScore = -Infinity;

    this._forEachGridCell((gx, gz, idx, wx, wz) => {
      if (this._walkable[idx] < 0.25) return;
      const dx = wx - hx;
      const dz = wz - hz;
      const d2 = dx * dx + dz * dz;
      if (d2 > maxR2) return;

      const vuln = this.vulnerability[idx];
      const threat = this.threat[idx];
      const dist = Math.sqrt(d2);
      // If no active threat yet, prefer a forward perimeter guard spot ~14-20u toward center
      const toMid = Math.hypot(wx - midX, wz - midZ);
      const idleBias = Math.max(0, 1.0 - Math.abs(dist - 16) / 16) * 0.2 - toMid * 0.001;
      const score = vuln * 2.5 + threat * 1.1 + idleBias;

      if (score > bestScore) {
        bestScore = score;
        best = { wx, wz, x: wx, z: wz, gx, gz, vulnerability: vuln, threat, score };
      }
    });

    if (best) return best;
    const fallbackCell = this.worldToCell(hx, hz);
    const fallbackPos = this.cellToWorld(fallbackCell.gx, fallbackCell.gz);
    return {
      ...fallbackPos,
      ...fallbackCell,
      vulnerability: 0,
      threat: 0,
      score: 0,
    };
  }

  _forEachCellInRing(
    wx: number,
    wz: number,
    minR: number,
    maxR: number,
    minWalkable: number,
    visitor: (gx: number, gz: number, idx: number, cellWx: number, cellWz: number, dist: number) => void
  ): void {
    const cx = Number.isFinite(wx) ? wx : this.worldSize * 0.5;
    const cz = Number.isFinite(wz) ? wz : this.worldSize * 0.5;
    const rMin = Math.max(0, Math.min(minR, maxR));
    const rMax = Math.max(rMin + this.cellSize, maxR);
    const rMin2 = rMin * rMin;
    const rMax2 = rMax * rMax;

    this._forEachGridCell((gx, gz, idx, cellWx, cellWz) => {
      if (this._walkable[idx] < minWalkable) return;
      const dx = cellWx - cx;
      const dz = cellWz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < rMin2 || d2 > rMax2) return;
      visitor(gx, gz, idx, cellWx, cellWz, Math.sqrt(d2));
    });
  }

  _forEachExploredSafeCellInRing(
    wx: number,
    wz: number,
    minR: number,
    maxR: number,
    maxThreat: number,
    visitor: (gx: number, gz: number, idx: number, cellWx: number, cellWz: number, dist: number, threat: number) => void
  ): void {
    this._forEachCellInRing(wx, wz, minR, maxR, 0.35, (gx, gz, idx, cellWx, cellWz, dist) => {
      const threat = this.threat[idx];
      if (threat > maxThreat) return;
      if (!this._isCellExplored(cellWx, cellWz)) return;
      visitor(gx, gz, idx, cellWx, cellWz, dist, threat);
    });
  }

  /**
   * Finds the highest-scoring walkable high-ground cell near `(wx, wz)` within `[minR, maxR]`
   * whose threat does not exceed `maxThreat`. Respects explored fog when present.
   */
  findHighGroundNear(wx: number, wz: number, minR = 0, maxR = 32, maxThreat = 8.0): HighGroundSpotResult | null {
    let best: HighGroundSpotResult | null = null;
    let bestScore = -Infinity;

    this._forEachExploredSafeCellInRing(wx, wz, minR, maxR, maxThreat, (gx, gz, idx, cellWx, cellWz, dist, threat) => {
      const hg = this.highGround[idx];
      if (hg <= 0) return;
      const control = this.control[idx];
      const elev = this._cellElev[idx];
      const score = hg * 3.0 + control * 0.35 - threat * 1.15 - dist * 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = {
          wx: cellWx,
          wz: cellWz,
          x: cellWx,
          z: cellWz,
          gx,
          gz,
          highGround: hg,
          elevation: elev,
          threat,
          control,
          score,
        };
      }
    });

    return best;
  }

  /**
   * Samples explored-gated Vitrix crystal density at `(wx, wz)` for Chitin mycelial turf staging/retreat.
   */
  sampleVitrixTurf(wx: number, wz: number): number {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return 0;
    if (!this._isCellExplored(wx, wz)) return 0;
    const { gx, gz } = this.worldToCell(wx, wz);
    return this._crystalGrid[gz * GRID_SIZE + gx] || 0;
  }

  /**
   * Finds the safest explored Vitrix crystal/mycelial turf cell within `maxR` of `(wx, wz)`
   * (strictly gated by explored fog) for Chitin +8 HP/s turf regen and Biomass Digestion staging.
   */
  findBestVitrixTurfSpot(wx: number, wz: number, maxR = 36, maxThreat = 8.0): VitrixTurfSpotResult | null {
    let best: VitrixTurfSpotResult | null = null;
    let bestScore = -Infinity;

    this._forEachExploredSafeCellInRing(wx, wz, 0, maxR, maxThreat, (gx, gz, idx, cellWx, cellWz, dist, threat) => {
      const density = this._crystalGrid[idx];
      if (density <= 0.05) return;
      const control = this.control[idx];
      const score = Math.min(24, density) * 2.4 + control * 0.4 - threat * 1.35 - dist * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = { wx: cellWx, wz: cellWz, x: cellWx, z: cellWz, gx, gz, vitrixDensity: density, threat, control, score };
      }
    });

    return best;
  }
}
