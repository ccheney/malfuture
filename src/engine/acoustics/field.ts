import { clamp, TILE_SIZE } from '../math.js';
import { Reflectors, type EchoPath } from './reflections.js';
import { BIOME } from '../../game/map/constants.js';
import type { Simulation, SimWeather } from '../../game/simulation.js';
import type { SpatialListener } from '../audio.js';

export interface PathLoss {
  transmission: number;
  cutoff: number;
  detour: number;
  hardness: number;
  edgeX?: number;
  edgeZ?: number;
}

const CLEAR: PathLoss = { transmission: 1, cutoff: 18000, detour: 0, hardness: 0.2 };

export type AcousticWeather = Pick<SimWeather, 'enabled' | 'windX' | 'windZ' | 'snowDepth' | 'wetness'>;
export type AcousticView = Pick<Simulation, 'map' | 'fog' | 'pathfinder' | 'localTeam'> & { weather?: AcousticWeather };

function reflectivity(biome: number): number {
  switch (biome) {
    case BIOME.CONCRETE:
    case BIOME.CLIFF:
      return 0.94;
    case BIOME.WATER:
    case BIOME.ASPHALT:
      return 0.72;
    case BIOME.MARSH:
    case BIOME.SEEP:
      return 0.08;
    default:
      return 0.2;
  }
}

/** A short-lived probe cache in the viewer's coordinate system. Never sample dynamic grids through fog. */
export class AcousticField {
  private view: AcousticView | null = null;
  private fullVision = false;
  private map?: AcousticView['map'];
  private team = -1;
  private nextRefresh = 0;
  private listenerTile = -1;
  private readonly faces = new Reflectors();
  private scanned = false;
  private readonly paths = new Map<number, PathLoss>();
  private remaining = 0;
  queries = 0;
  hardness = CLEAR.hardness;

  begin(view: AcousticView | null, fullVision: boolean, ear: SpatialListener, now: number, shed: number): boolean {
    const changed = view?.map !== this.map || this.team !== (view?.localTeam ?? -1) || fullVision !== this.fullVision;
    this.view = view;
    this.map = view?.map;
    this.fullVision = fullVision;
    this.team = view?.localTeam ?? -1;
    this.remaining = shed >= 2 ? 0 : shed ? 3 : 8;
    this.queries = 0;
    const tile = this.index(ear.x, ear.z);
    if (changed || tile !== this.listenerTile || now >= this.nextRefresh) {
      this.paths.clear();
      this.scanned = false;
      this.listenerTile = tile;
      this.nextRefresh = now + 0.12;
      this.hardness = this.probe(ear.x, ear.z);
    }
    return changed;
  }

  private index(x: number, z: number): number {
    const v = this.view;
    if (!v) return -1;
    const tx = Math.floor(x / TILE_SIZE);
    const tz = Math.floor(z / TILE_SIZE);
    if (tx < 0 || tz < 0 || tx >= v.map.size || tz >= v.map.size) return -1;
    if (!this.fullVision && !v.fog?.isWorldVisible?.(x, z)) return -1;
    return tz * v.map.size + tx;
  }

  // A negative value terminates a probe at the fog boundary.
  private readonly faceAt = (x: number, z: number): number => {
    const i = this.index(x, z);
    const v = this.view;
    if (!v || i < 0 || this.listenerTile < 0) return -1;
    if (v.pathfinder.buildingGrid[i]) return 0.94;
    if (v.map.heights[i] > v.map.heights[this.listenerTile] + 1.8) return 0.78;
    return v.pathfinder.propGrid[i] ? 0.51 : 0;
  };

  reflections(ear: SpatialListener, x: number, z: number): EchoPath[] {
    if (this.listenerTile < 0 || this.index(x, z) < 0) return [];
    if (!this.scanned) {
      this.faces.scan(ear, this.faceAt);
      this.scanned = true;
    }
    return this.faces.paths(ear, x, z, this.faceAt);
  }

  private surface(i: number): number {
    const v = this.view;
    if (!v || i < 0) return CLEAR.hardness;
    if (v.pathfinder.buildingGrid[i] || v.pathfinder.propGrid[i]) return 1;
    return reflectivity(v.map.biomes[i]);
  }

  private probe(x: number, z: number): number {
    const offset = 2 * TILE_SIZE;
    return (
      (this.surface(this.index(x, z)) * 2 +
        this.surface(this.index(x + offset, z)) +
        this.surface(this.index(x - offset, z)) +
        this.surface(this.index(x, z + offset)) +
        this.surface(this.index(x, z - offset))) /
      6
    );
  }

  /** Trace one direct ray and test the shoulders of its strongest blocker for a shorter edge path. */
  trace(ear: SpatialListener, x: number, z: number, elevation: number, previous: PathLoss = CLEAR): PathLoss {
    const v = this.view;
    const start = this.listenerTile;
    if (!v || start < 0) return CLEAR;
    const end = this.index(x, z);
    if (end < 0) return CLEAR;
    const key = end * 2 + Number(elevation > 2);
    const cached = this.paths.get(key);
    if (cached) return cached;
    if (this.remaining <= 0) return previous;
    this.remaining--;
    this.queries++;

    const dx = x - ear.x;
    const dz = z - ear.z;
    const d = Math.hypot(dx, dz);
    const steps = Math.min(64, Math.ceil(d / TILE_SIZE));
    const heights = v.map.heights;
    const from = heights[start] + 1.8;
    const to = heights[end] + 1.2 + elevation;
    let edgeX = 0,
      edgeZ = 0;
    let loss = 0;
    let detour = 0;
    let cutoff = CLEAR.cutoff;
    let hard = (this.hardness + this.surface(end)) * 0.5;
    for (let j = 2; j < steps - 1; j++) {
      const t = j / steps;
      const px = ear.x + t * dx;
      const pz = ear.z + t * dz;
      const i = this.index(px, pz);
      if (i < 0) continue;
      const y = from + (to - from) * t;
      const ridge = heights[i] > y;
      const wall = v.pathfinder.buildingGrid[i] && heights[i] + 4 > y;
      const prop = v.pathfinder.propGrid[i] && heights[i] + 2.6 > y;
      if (!ridge && !wall && !prop) continue;
      const strength = ridge ? 0.83 : wall ? 0.67 : 0.4;
      if (strength <= loss) continue;
      const shoulder = (1.5 * TILE_SIZE) / d;
      const open = (side: number): boolean => {
        const n = this.index(px + dz * shoulder * side, pz - dx * shoulder * side);
        return n >= 0 && heights[n] < y && !v.pathfinder.buildingGrid[n] && !v.pathfinder.propGrid[n];
      };
      const left = open(-1),
        right = open(1);
      const edge = left || right;
      const attenuation = strength * (edge ? 0.65 : 1);
      if (attenuation <= loss) continue;
      loss = attenuation;
      cutoff = (ridge ? 820 : wall ? 1450 : 3300) * (edge ? 1.5 : 1);
      // A one-sided gap pulls the residual direct image toward its visible edge.
      const bias = Number(right) - Number(left);
      edgeX = bias * dz * shoulder;
      edgeZ = -bias * dx * shoulder;
      const halfWidth = shoulder * d;
      detour = edge ? Math.hypot(d * t, halfWidth) + Math.hypot(d * (1 - t), halfWidth) - d : 3.6;
      hard = Math.max(hard, this.surface(i) * 0.85);
    }
    const result = { transmission: 1 - loss, cutoff, detour, edgeX, edgeZ, hardness: clamp(hard, 0, 1) };
    this.paths.set(key, result);
    return result;
  }
}
