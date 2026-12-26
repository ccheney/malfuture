import { activeCity } from './cityPresentation.js';
/**
 * Ambient urban traffic (hover & ground lanes) and pedestrian civilian simulation.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, lerpAngle } from '../../engine/math.js';
import { BIOME, getSpawnZoneBounds } from '../mapGen.js';
import { forEachDiskTile } from '../map/constants.js';
import { getPlaceById, type Link, type WorldGraph } from '../map/worldGraph.js';
import { MAX_EFFECTS } from './propsAndCraters.js';
import { isTileInSpawnBounds } from '../worldSystemHelpers.js';
import type { Simulation } from '../simulation.js';
import { combatCueTeam } from './combatCues.js';

export const ROAD_WEIGHT_SPUR = 1;
export const ROAD_WEIGHT_UNCLASSIFIED = 2;
export const ROAD_WEIGHT_ARTERIAL = 4;
export const ROAD_WEIGHT_DISTRICT = 5;
export const ROAD_WEIGHT_HIGHWAY = 18;

// A car's target is its current tile or one cardinal step away. Portals
// replace both tiles together, and reversing only swaps the pair.
const CARDINAL_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const GROUND_LANE_OFFSET = 0.3 * TILE_SIZE; // 0.60 world units right-of-center for clean two-way passing

function isSpurLink(graph: WorldGraph, link: Link): boolean {
  if (link.cls !== 'arterial') return false;
  const fromPlace = getPlaceById(graph, link.from);
  const toPlace = getPlaceById(graph, link.to);
  return (
    fromPlace?.kind === 'scene' ||
    toPlace?.kind === 'scene' ||
    fromPlace?.kind === 'resource' ||
    toPlace?.kind === 'resource'
  );
}

function stampPathWeight(weights: Uint8Array, path: ReadonlyArray<[number, number]>, radius: number, w: number): void {
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const ax = p[0];
    const az = p[1];
    const bx = i + 1 < path.length ? path[i + 1][0] : ax;
    const bz = i + 1 < path.length ? path[i + 1][1] : az;
    const steps = Math.max(1, Math.abs(bx - ax), Math.abs(bz - az));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = Math.round(ax + (bx - ax) * t);
      const cz = Math.round(az + (bz - az) * t);
      for (let dz = -radius; dz <= radius; dz++) {
        const tz = cz + dz;
        if (tz < 0 || tz >= MAP_SIZE) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const tx = cx + dx;
          if (tx < 0 || tx >= MAP_SIZE) continue;
          const idx = tz * MAP_SIZE + tx;
          if (w > weights[idx]) weights[idx] = w;
        }
      }
    }
  }
}

/**
 * Classify every tile into a ground-traffic spawn/routing weight driven by `worldGraph` link class:
 * highway (18) > district street (5) > hub-to-hub arterial (4) > unclassified asphalt (2) > scene/resource spur & track (1).
 */
export function classifyRoadLinkWeights(map: Simulation['map'] | undefined | null): Uint8Array {
  const weights = new Uint8Array(MAP_SIZE * MAP_SIZE);
  if (!map) return weights;
  const graph = map.worldGraph as Partial<WorldGraph> | undefined;
  const fullGraph: WorldGraph | null =
    graph && Array.isArray(graph.links) && Array.isArray(graph.places) ? (graph as WorldGraph) : null;
  if (fullGraph) {
    // 1. Lowest weight first: spurs & tracks
    for (let i = 0; i < fullGraph.links.length; i++) {
      const link = fullGraph.links[i];
      if (!link || !Array.isArray(link.path) || link.path.length === 0) continue;
      if (link.cls === 'track' || isSpurLink(fullGraph, link)) {
        stampPathWeight(weights, link.path, 1, ROAD_WEIGHT_SPUR);
      }
    }
    // 2. Hub-to-hub arterials
    for (let i = 0; i < fullGraph.links.length; i++) {
      const link = fullGraph.links[i];
      if (!link || !Array.isArray(link.path) || link.path.length === 0) continue;
      if (link.cls === 'arterial' && !isSpurLink(fullGraph, link)) {
        stampPathWeight(weights, link.path, 1, ROAD_WEIGHT_ARTERIAL);
      }
    }
  }
  // 3. District asphalt grids
  const districts = Array.isArray(map.urbanDistricts) ? map.urbanDistricts : [];
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (!d) continue;
    const r = Math.max(1, (d.radius || 12) + 1);
    forEachDiskTile(d.cx, d.cz, r, MAP_SIZE, (tx, tz) => {
      const idx = tz * MAP_SIZE + tx;
      if (ROAD_WEIGHT_DISTRICT > weights[idx]) weights[idx] = ROAD_WEIGHT_DISTRICT;
    });
  }
  // 4. Highest weight last: highways
  if (fullGraph) {
    for (let i = 0; i < fullGraph.links.length; i++) {
      const link = fullGraph.links[i];
      if (!link || link.cls !== 'highway' || !Array.isArray(link.path) || link.path.length === 0) continue;
      stampPathWeight(weights, link.path, 2, ROAD_WEIGHT_HIGHWAY);
    }
  }
  // 5. Fallback baseline for any unclassified asphalt
  const biomes = map.biomes;
  if (biomes) {
    for (let idx = 0; idx < weights.length; idx++) {
      if (biomes[idx] === BIOME.ASPHALT && weights[idx] === 0) {
        weights[idx] = ROAD_WEIGHT_UNCLASSIFIED;
      }
    }
  }
  return weights;
}

function buildWeightCdf(tiles: ReadonlyArray<[number, number]>, weights: Uint8Array): Float64Array {
  const cdf = new Float64Array(tiles.length);
  let total = 0;
  for (let i = 0; i < tiles.length; i++) {
    const [tx, tz] = tiles[i];
    const w = Math.max(1, weights[tz * MAP_SIZE + tx] || 1);
    total += w;
    cdf[i] = total;
  }
  return cdf;
}

function pickWeightedCdfIndex(cdf: Float64Array, u: number): number {
  const n = cdf.length;
  if (n <= 1) return 0;
  const target = clamp(u, 0, 0.999999999) * cdf[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cdf[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

interface RoadNetwork {
  roadWeights: Uint8Array;
  roadCdf: Float64Array;
  occupied: Uint8Array;
}
const _roadTrafficCache = new WeakMap<Simulation, RoadNetwork>();

// The civilian road network is narrower than the unit navigation mesh.
// A vault on a boulevard or a cabinet on the verge can interrupt a lane.
// Keep this private mask separate from both the map and player pathfinding.
function roadObstacles(map: Simulation['map']) {
  const mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const keys = [
    'vaultSpawns',
    'salvageNodes',
    'techLandmarks',
    'garrisons',
    'sacredSites',
    'geoVents',
    'streetTransformers',
    'stealthParks',
    'cryoLeaks',
    'seepNodes',
    'scrapFields',
    'cacheSpawns',
    'relicSpawns',
  ] as const;
  const anchors = map as Partial<Record<(typeof keys)[number], { tx: number; tz: number }[]>>;
  for (const key of keys) {
    const wide =
      key === 'vaultSpawns' ||
      key === 'scrapFields' ||
      key === 'garrisons' ||
      key === 'salvageNodes' ||
      key === 'techLandmarks';
    const pad = wide ? 1 : 0;
    for (const a of anchors[key] ?? []) {
      for (let z = Math.max(0, a.tz - pad); z <= Math.min(MAP_SIZE - 1, a.tz + pad); z++) {
        mask.fill(1, z * MAP_SIZE + Math.max(0, a.tx - pad), z * MAP_SIZE + Math.min(MAP_SIZE, a.tx + pad + 1));
      }
    }
  }
  return mask;
}

function getOrBuildRoadTrafficCache(sim: Simulation): RoadNetwork {
  let entry = _roadTrafficCache.get(sim);
  if (!entry || entry.roadCdf.length !== sim._roadSpawnTiles.length) {
    const roadWeights = classifyRoadLinkWeights(sim.map);
    const roadCdf = buildWeightCdf(sim._roadSpawnTiles, roadWeights);
    entry = { roadWeights, roadCdf, occupied: roadObstacles(sim.map) };
    _roadTrafficCache.set(sim, entry);
  }
  return entry;
}

function isAsphaltTile(
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  buildingGrid: Uint8Array,
  occupied: Uint8Array,
  tx: number,
  tz: number
): boolean {
  if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
  const idx = tz * MAP_SIZE + tx;
  return biomes[idx] === BIOME.ASPHALT && walkGrid[idx] === 1 && buildingGrid[idx] === 0 && !occupied[idx];
}

// Track one center per ground unit. An overlapping footprint can be cleared
// twice because the entire previous tick is erased before any new writes.
const _dirtyAmbientMaskCache = new WeakMap<Simulation, { maskRef: Uint8Array; centers: Uint32Array; count: number }>();

function markTrafficFootprint(mask: Uint8Array, center: number, value: 0 | 1): void {
  mask[center] = value;
  mask[center - 1] = value;
  mask[center + 1] = value;
  mask[center - MAP_SIZE] = value;
  mask[center + MAP_SIZE] = value;
}

export const cityAmbientMethods = {
  _initAmbientCity(this: Simulation): void {
    const rng = this._ambientRng;
    this.hoverTraffic.length = 0;
    this.groundTraffic.length = 0;
    this.civilians.length = 0;
    this._roadSpawnTiles.length = 0;

    // Authored campaign streets & walkable homes use smaller bounded footprints
    // with intentional civilian/convoy actors rather than 1,880 skirmish cars/pedestrians.
    if ((this.map as { isCampaignMap?: boolean } | null)?.isCampaignMap) {
      return;
    }

    // 1. 720 miniature Flying Hover-Cars: ~85% concentrated in multi-plane city-center orbits & canyon shuttles,
    //    ~15% sparse inter-city commuter airways flying cleanly between urban hubs
    const halfWorld = WORLD_SIZE * 0.5;
    const rawDistricts = Array.isArray(this.map?.urbanDistricts) ? this.map.urbanDistricts : [];
    interface TrafficHub {
      kind: string;
      hx: number;
      hz: number;
      rWorld: number;
    }
    const allHubs: TrafficHub[] =
      rawDistricts.length > 0
        ? rawDistricts.map((d) => ({
            kind: d.kind,
            hx: clamp((d.cx + 0.5) * TILE_SIZE, 18, WORLD_SIZE - 18),
            hz: clamp((d.cz + 0.5) * TILE_SIZE, 18, WORLD_SIZE - 18),
            rWorld: Math.max(18, (d.radius || 16) * TILE_SIZE),
          }))
        : [{ kind: 'megacity_core', hx: halfWorld, hz: halfWorld, rWorld: 38 }];
    const megaHubs = allHubs.filter((h) => h.kind === 'megacity_core');
    const secondaryHubs = allHubs.filter((h) => h.kind !== 'megacity_core');
    const hoverCount = 720;

    const pickWeightedHub = (preferMegaBias = 0.82): TrafficHub => {
      if (megaHubs.length > 0 && (secondaryHubs.length === 0 || rng.next() < preferMegaBias)) {
        return megaHubs[rng.int(0, megaHubs.length - 1)];
      }
      return allHubs[rng.int(0, allHubs.length - 1)];
    };

    const shuttleAngles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, (2 * Math.PI) / 3, (3 * Math.PI) / 4];

    // Pre-build weighted worldGraph commuter corridors (highway > maglev > arterial > track)
    interface HoverCorridor {
      ax: number;
      az: number;
      bx: number;
      bz: number;
      w: number;
    }
    const commuterCorridors: HoverCorridor[] = [];
    const rawGraph = this.map?.worldGraph as Partial<WorldGraph> | undefined;
    const graph: WorldGraph | null =
      rawGraph && Array.isArray(rawGraph.links) && Array.isArray(rawGraph.places) ? (rawGraph as WorldGraph) : null;
    if (graph) {
      for (let li = 0; li < graph.links.length; li++) {
        const link = graph.links[li];
        if (!link || !Array.isArray(link.path) || link.path.length < 2) continue;
        let w = 0;
        if (link.cls === 'highway') w = 6;
        else if (link.cls === 'maglev') w = 5;
        else if (link.cls === 'arterial') w = isSpurLink(graph, link) ? 1 : 3;
        else if (link.cls === 'track') w = 1;
        if (w <= 0) continue;
        const p0 = link.path[0];
        const pMid = link.path[Math.floor(link.path.length * 0.5)];
        const p1 = link.path[link.path.length - 1];
        const d0Mid = Math.hypot(pMid[0] - p0[0], pMid[1] - p0[1]);
        const dMid1 = Math.hypot(p1[0] - pMid[0], p1[1] - pMid[1]);
        const pushCorridor = (a: readonly [number, number], b: readonly [number, number]): void => {
          commuterCorridors.push({
            ax: clamp((a[0] + 0.5) * TILE_SIZE, 12, WORLD_SIZE - 12),
            az: clamp((a[1] + 0.5) * TILE_SIZE, 12, WORLD_SIZE - 12),
            bx: clamp((b[0] + 0.5) * TILE_SIZE, 12, WORLD_SIZE - 12),
            bz: clamp((b[1] + 0.5) * TILE_SIZE, 12, WORLD_SIZE - 12),
            w,
          });
        };
        if (link.path.length >= 8 && d0Mid >= 8 && dMid1 >= 8) {
          pushCorridor(p0, pMid);
          pushCorridor(pMid, p1);
        } else if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) >= 8) {
          pushCorridor(p0, p1);
        }
      }
    }
    const corridorCdf = new Float64Array(commuterCorridors.length);
    let corridorTotal = 0;
    for (let ci = 0; ci < commuterCorridors.length; ci++) {
      corridorTotal += commuterCorridors[ci].w;
      corridorCdf[ci] = corridorTotal;
    }

    for (let i = 0; i < hoverCount; i++) {
      const tier = i < 240 ? 0 : i < 500 ? 1 : 2;
      const roleBucket = (i * 7 + (i >> 3)) % 20;
      const isRing = roleBucket < 12; // ~60%: heavy multi-plane city-core orbital rings
      const isShuttle = roleBucket >= 12 && roleBucket < 17; // ~25%: dense city canyon shuttles
      // else ~15%: sparse inter-city commuter airways between districts

      const alt = tier === 0 ? rng.range(2.1, 3.4) : tier === 1 ? rng.range(4.2, 6.8) : rng.range(7.8, 12.8);
      const speed = tier === 0 ? rng.range(6.8, 9.6) : tier === 1 ? rng.range(10.5, 14.5) : rng.range(15.0, 21.0);
      const scale = tier === 0 ? rng.range(0.76, 1.0) : tier === 1 ? rng.range(0.8, 1.08) : rng.range(0.78, 1.12);
      const bobAmp = tier === 0 ? 0.08 : tier === 1 ? 0.14 : 0.22;

      if (isRing) {
        const hub = pickWeightedHub(0.8);
        const ringDir = i % 2 === 0 ? 1 : -1;
        const rx = clamp(hub.rWorld * rng.range(0.24, 1.0), 7.5, hub.rWorld * 1.02);
        const rz = clamp(rx * rng.range(0.72, 1.28), 7.5, hub.rWorld * 1.05);
        const ringRadius = (rx + rz) * 0.5;
        const ringAngle = rng.range(0, Math.PI * 2);
        const rot = rng.range(0, Math.PI);
        const ringCos = Math.cos(rot);
        const ringSin = Math.sin(rot);
        const ringOmega = (ringDir * speed) / Math.max(8, ringRadius);

        const lx = Math.cos(ringAngle) * rx;
        const lz = Math.sin(ringAngle) * rz;
        const dlx = -Math.sin(ringAngle) * rx * ringOmega;
        const dlz = Math.cos(ringAngle) * rz * ringOmega;
        const x = clamp(hub.hx + lx * ringCos - lz * ringSin, 6, WORLD_SIZE - 6);
        const z = clamp(hub.hz + lx * ringSin + lz * ringCos, 6, WORLD_SIZE - 6);
        const vx = dlx * ringCos - dlz * ringSin;
        const vz = dlx * ringSin + dlz * ringCos;

        this.hoverTraffic.push({
          x,
          y: alt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'city_ring',
          _baseY: alt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _waveAmp: tier === 0 ? rng.range(0.12, 0.28) : rng.range(0.32, 0.92),
          _hx: hub.hx,
          _hz: hub.hz,
          _rx: rx,
          _rz: rz,
          _ringRadius: ringRadius,
          _ringAngle: ringAngle,
          _ringOmega: ringOmega,
          _ringCos: ringCos,
          _ringSin: ringSin,
        });
      } else if (isShuttle) {
        const hub = pickWeightedHub(0.85);
        const baseAng = shuttleAngles[rng.int(0, shuttleAngles.length - 1)] + (i % 2 === 0 ? 0 : Math.PI);
        const ux = Math.cos(baseAng);
        const uz = Math.sin(baseAng);
        const px = -uz;
        const pz = ux;
        const halfSpan = hub.rWorld * rng.range(0.62, 1.02);
        const laneOff = rng.range(-hub.rWorld * 0.72, hub.rWorld * 0.72);
        const pos = rng.range(-halfSpan, halfSpan);
        const x = clamp(hub.hx + ux * pos + px * laneOff, 6, WORLD_SIZE - 6);
        const z = clamp(hub.hz + uz * pos + pz * laneOff, 6, WORLD_SIZE - 6);
        const vx = ux * speed;
        const vz = uz * speed;

        this.hoverTraffic.push({
          x,
          y: alt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'city_shuttle',
          _baseY: alt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _hx: hub.hx + px * laneOff,
          _hz: hub.hz + pz * laneOff,
          _ux: ux,
          _uz: uz,
          _pos: pos,
          _halfSpan: halfSpan,
          _speed: speed,
          _ringRadius: 0,
        });
      } else {
        // Sparse inter-city commuters gliding cleanly along worldGraph link corridors (fallback to urban hub pairs)
        const commAlt = tier === 0 ? rng.range(3.6, 5.2) : alt;
        let pAx: number;
        let pAz: number;
        let pBx: number;
        let pBz: number;
        if (commuterCorridors.length > 0 && corridorTotal > 0) {
          const corr = commuterCorridors[pickWeightedCdfIndex(corridorCdf, rng.next())];
          pAx = corr.ax;
          pAz = corr.az;
          pBx = corr.bx;
          pBz = corr.bz;
        } else {
          const hubA = pickWeightedHub(0.75);
          let hubB = hubA;
          if (allHubs.length > 1) {
            for (let tries = 0; tries < 6 && hubB === hubA; tries++) {
              hubB = allHubs[rng.int(0, allHubs.length - 1)];
            }
            if (hubB === hubA) {
              hubB = allHubs[(allHubs.indexOf(hubA) + 1) % allHubs.length];
            }
          }
          pAx = hubA.hx;
          pAz = hubA.hz;
          pBx = hubB.hx;
          pBz = hubB.hz;
        }
        const dirSign = i % 2 === 0 ? 1 : -1;
        const rawDx = pBx - pAx;
        const rawDz = pBz - pAz;
        const segLen = Math.max(16, Math.hypot(rawDx, rawDz));
        const ux = rawDx / segLen;
        const uz = rawDz / segLen;
        const px = -uz;
        const pz = ux;
        const laneOff = dirSign * rng.range(1.6, 4.2);
        const ax = pAx + px * laneOff;
        const az = pAz + pz * laneOff;
        const bx = pBx + px * laneOff;
        const bz = pBz + pz * laneOff;
        const tProg = rng.next();
        const x = clamp(lerp(ax, bx, tProg), 6, WORLD_SIZE - 6);
        const z = clamp(lerp(az, bz, tProg), 6, WORLD_SIZE - 6);
        const vx = ux * dirSign * speed;
        const vz = uz * dirSign * speed;

        this.hoverTraffic.push({
          x,
          y: commAlt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'commuter',
          _baseY: commAlt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _ax: ax,
          _az: az,
          _dx: bx - ax,
          _dz: bz - az,
          _segLen: segLen,
          _tProg: tProg,
          _tRate: (dirSign * speed) / segLen,
          _ringRadius: 0,
        });
      }
    }

    // Collect valid asphalt road tiles with at least one adjacent asphalt tile (outside spawn build zones)
    const spawns = this.map.spawns || [];
    const spawnBounds = spawns.map((s) => getSpawnZoneBounds(s));
    const inSpawnZone = (tx: number, tz: number): boolean => isTileInSpawnBounds(spawnBounds, tx, tz);

    const occupied = roadObstacles(this.map);
    const isRoadTile = (tx: number, tz: number): boolean => {
      if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
      const idx = tz * MAP_SIZE + tx;
      return this.map.biomes[idx] === BIOME.ASPHALT && this.map.walkGrid[idx] === 1 && !occupied[idx];
    };

    const sidewalkTiles: Array<[number, number]> = [];

    for (let tz = 3; tz < MAP_SIZE - 3; tz++) {
      for (let tx = 3; tx < MAP_SIZE - 3; tx++) {
        if (inSpawnZone(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        const biome = this.map.biomes[idx];
        if (biome === BIOME.ASPHALT && this.map.walkGrid[idx] === 1 && !occupied[idx]) {
          let hasNext = false;
          for (let d = 0; d < 4; d++) {
            if (isRoadTile(tx + CARDINAL_DIRS[d][0], tz + CARDINAL_DIRS[d][1])) {
              hasNext = true;
              break;
            }
          }
          if (hasNext) this._roadSpawnTiles.push([tx, tz]);
        } else if (biome === BIOME.DIRT && this.pathfinder.isTileWalkable(tx, tz)) {
          let adjUrbanOrRoad = false;
          for (let d = 0; d < 4; d++) {
            const nx = tx + CARDINAL_DIRS[d][0];
            const nz = tz + CARDINAL_DIRS[d][1];
            const nIdx = nz * MAP_SIZE + nx;
            if (this.map.biomes[nIdx] === BIOME.ASPHALT || this.pathfinder.propGrid[nIdx] === 1) {
              adjUrbanOrRoad = true;
              break;
            }
          }
          if (adjUrbanOrRoad) sidewalkTiles.push([tx, tz]);
        }
      }
    }

    // 2. 680 miniature Ground Cars weighted by worldGraph link class (highways carry dense convoys > arterials > spurs)
    const roadWeights = classifyRoadLinkWeights(this.map);
    const roadCdf = buildWeightCdf(this._roadSpawnTiles, roadWeights);
    _roadTrafficCache.set(this, { roadWeights, roadCdf, occupied });

    const roadCount = this._roadSpawnTiles.length;
    const groundCount = roadCount > 0 ? 680 : 0;
    const pushGroundCar = (
      tx: number,
      tz: number,
      nextTx: number,
      nextTz: number,
      laneOffset: number,
      stagger: number,
      speed: number,
      colorStyle: number
    ): void => {
      const dtx = nextTx - tx;
      const dtz = nextTz - tz;
      const wx = clamp((tx + 0.5 + dtx * stagger) * TILE_SIZE - dtz * laneOffset, 2.0, WORLD_SIZE - 2.0);
      const wz = clamp((tz + 0.5 + dtz * stagger) * TILE_SIZE + dtx * laneOffset, 2.0, WORLD_SIZE - 2.0);
      this.groundTraffic.push({
        x: wx,
        y: this.map.getHeightAtWorld(wx, wz),
        z: wz,
        yaw: Math.atan2(dtx, dtz),
        tx,
        tz,
        nextTx,
        nextTz,
        laneOffset,
        speed,
        scale: rng.range(1.18, 1.48),
        colorStyle,
        alive: true,
        respawnTimer: 0,
        _pauseTimer: 0,
        _hTileIdx: undefined,
        _hVer: undefined,
      });
    };

    for (let i = 0; i < groundCount; i++) {
      const tileIdx = pickWeightedCdfIndex(roadCdf, rng.next());
      const pick = this._roadSpawnTiles[tileIdx];
      const tx = pick[0];
      const tz = pick[1];
      let bestNextTx = tx;
      let bestNextTz = tz;
      let bestNextW = -1;
      const candNext: Array<[number, number, number]> = [];
      for (let d = 0; d < 4; d++) {
        const nx = tx + CARDINAL_DIRS[d][0];
        const nz = tz + CARDINAL_DIRS[d][1];
        if (isRoadTile(nx, nz)) {
          const nw = roadWeights[nz * MAP_SIZE + nx] || 1;
          candNext.push([nx, nz, nw]);
          if (nw > bestNextW) {
            bestNextW = nw;
            bestNextTx = nx;
            bestNextTz = nz;
          }
        }
      }
      let nextTx = bestNextTx;
      let nextTz = bestNextTz;
      if (candNext.length > 1) {
        let candTotal = 0;
        for (let ci = 0; ci < candNext.length; ci++) candTotal += candNext[ci][2];
        let roll = rng.next() * candTotal;
        for (let ci = 0; ci < candNext.length; ci++) {
          roll -= candNext[ci][2];
          if (roll <= 0) {
            nextTx = candNext[ci][0];
            nextTz = candNext[ci][1];
            break;
          }
        }
      }
      const tileWeight = roadWeights[tz * MAP_SIZE + tx] || 1;
      const laneOffset = rng.range(0.28, 0.44) * TILE_SIZE;
      const stagger = rng.range(0.0, 0.72);
      const speed = tileWeight >= ROAD_WEIGHT_HIGHWAY ? rng.range(4.2, 6.2) : rng.range(3.2, 5.6);
      const colorStyle = rng.int(0, 9);
      pushGroundCar(tx, tz, nextTx, nextTz, laneOffset, stagger, speed, colorStyle);

      // Spawn small highway convoy followers on major highway corridors
      if (i + 1 < groundCount && tileWeight >= ROAD_WEIGHT_HIGHWAY && isRoadTile(nextTx, nextTz) && rng.next() < 0.35) {
        const dtx = nextTx - tx;
        const dtz = nextTz - tz;
        const aheadTx = nextTx + dtx;
        const aheadTz = nextTz + dtz;
        const followNextTx = isRoadTile(aheadTx, aheadTz) ? aheadTx : nextTx;
        const followNextTz = isRoadTile(aheadTx, aheadTz) ? aheadTz : nextTz;
        pushGroundCar(nextTx, nextTz, followNextTx, followNextTz, laneOffset, rng.range(0.05, 0.35), speed, colorStyle);
        i++;
      }
    }

    // 3. 480 miniature Pedestrian Civilians bustling on walkable sidewalks, plazas & crosswalk edges
    const civPool = sidewalkTiles.length > 0 ? sidewalkTiles : this._roadSpawnTiles;
    const civCount = civPool.length > 0 ? 480 : 0;
    for (let i = 0; i < civCount; i++) {
      const pick = civPool[rng.int(0, civPool.length - 1)];
      const tx = pick[0];
      const tz = pick[1];
      const wx = clamp((tx + 0.5) * TILE_SIZE + rng.range(-0.62, 0.62), 3, WORLD_SIZE - 3);
      const wz = clamp((tz + 0.5) * TILE_SIZE + rng.range(-0.62, 0.62), 3, WORLD_SIZE - 3);
      const ang = rng.range(0, Math.PI * 2);
      const spd = rng.range(1.1, 1.75);
      this.civilians.push({
        x: wx,
        y: this.map.getHeightAtWorld(wx, wz),
        z: wz,
        yaw: ang,
        vx: Math.sin(ang) * spd,
        vz: Math.cos(ang) * spd,
        speed: spd,
        scale: rng.range(0.84, 1.14),
        colorStyle: rng.int(0, 9),
        bobPhase: rng.range(0, Math.PI * 2),
        panicking: false,
        panicTimer: 0,
        _baseSpeed: spd,
        _turnTimer: rng.range(2.5, 6.5),
        _hTileIdx: undefined,
        _hVer: undefined,
      });
    }
  },

  _alertCivilians(this: Simulation, wx: number, wz: number, radius = 18): void {
    const city = activeCity(this);
    if (city) return city._alertCivilians(wx, wz, radius);
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || this.civilians.length === 0) return;
    const r2 = radius * radius;
    for (let i = 0; i < this.civilians.length; i++) {
      const c = this.civilians[i];
      const dx = c.x - wx;
      const dz = c.z - wz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r2) {
        const d = Math.sqrt(d2);
        const nx = d > 0.01 ? dx / d : Math.sin(c.bobPhase);
        const nz = d > 0.01 ? dz / d : Math.cos(c.bobPhase);
        c.panicking = true;
        c.panicTimer = 5.0;
        c.speed = 4.5;
        c.vx = nx * 4.5;
        c.vz = nz * 4.5;
        c.yaw = Math.atan2(c.vx, c.vz);
      }
    }
  },

  /** `team`, when given, is the side whose blast caught the traffic; it only tags the audio cue. */
  _damageGroundTrafficInRadius(
    this: Simulation,
    wx: number,
    wz: number,
    radius: number,
    dmg: number,
    team?: number
  ): void {
    const city = activeCity(this);
    if (city) return city._damageGroundTrafficInRadius(wx, wz, radius, dmg, team);
    if (dmg < 15 || this.groundTraffic.length === 0) return;
    const hitR = radius + 0.9;
    const hitR2 = hitR * hitR;
    for (let i = 0; i < this.groundTraffic.length; i++) {
      const car = this.groundTraffic[i];
      if (!car.alive) continue;
      const dx = car.x - wx;
      const dz = car.z - wz;
      if (dx * dx + dz * dz <= hitR2) {
        car.alive = false;
        car.respawnTimer = 18.0 + this._ambientRng.range(0, 12.0);
        this.pushEffect({
          type: 'explosion',
          blastProfile: 'fuel_thermobaric',
          toxic: false,
          x: car.x,
          y: car.y + 0.5,
          z: car.z,
          radius: 2.6,
          big: false,
          shake: 0.36,
          life: 0.65,
          maxLife: 0.65,
        });
        this._emitAudioEvent({
          kind: 'explosion',
          x: car.x,
          z: car.z,
          radius: 2.6,
          big: false,
          team: combatCueTeam({ team }),
        });
        this._alertCivilians(car.x, car.z, 16);
      }
    }
  },

  _updateAmbientCity(this: Simulation, dt: number): void {
    const rng = this._ambientRng;
    const unitMask = this._ambientUnitMask;

    // For very large formations a single fill is cheaper than extending
    // the scratch list. The limit only affects how the next tick clears.
    let dirtyState = _dirtyAmbientMaskCache.get(this);
    if (!dirtyState) {
      dirtyState = { maskRef: unitMask, centers: new Uint32Array(512), count: 0 };
      _dirtyAmbientMaskCache.set(this, dirtyState);
      unitMask.fill(0);
    } else if (dirtyState.maskRef !== unitMask || dirtyState.count > dirtyState.centers.length) {
      unitMask.fill(0);
      dirtyState.maskRef = unitMask;
    } else {
      for (let k = 0; k < dirtyState.count; k++) {
        markTrafficFootprint(unitMask, dirtyState.centers[k], 0);
      }
    }
    const centers = dirtyState.centers;
    let count = 0;
    for (let uIdx = 0; uIdx < this.units.length; uIdx++) {
      const u = this.units[uIdx];
      if (!u || u.hp <= 0 || u.flying) continue;
      const utx = clamp(Math.floor(u.x / TILE_SIZE), 1, MAP_SIZE - 2);
      const utz = clamp(Math.floor(u.z / TILE_SIZE), 1, MAP_SIZE - 2);
      const base = utz * MAP_SIZE + utx;
      if (count < centers.length) centers[count] = base;
      count++;
      markTrafficFootprint(unitMask, base, 1);
    }
    dirtyState.count = count;

    stepHoverTraffic(this, dt);
    stepGroundTraffic(this, dt);
    stepPedestrians(this, dt);

    // 4. Deterministic ambient emitters (steam vents, flare stack embers, waterfall mist, tunnel vent wisps)
    const emitters = (
      this.map as
        | { ambientEmitters?: Array<{ x: number; z: number; kind: string; intensity?: number; color?: string }> }
        | undefined
    )?.ambientEmitters;
    if (Array.isArray(emitters) && emitters.length > 0 && Array.isArray(this.effects)) {
      const ambientCap = Math.max(0, MAX_EFFECTS - 48);
      if (this.effects.length < ambientCap && (this.tick % 4 === 0 || dt >= 0.2)) {
        const stride = Math.max(1, Math.ceil(emitters.length / 24));
        const phase = (this.tick >> 2) % stride;
        for (let i = phase; i < emitters.length && this.effects.length < ambientCap; i += stride) {
          const em = emitters[i];
          if (!em || !Number.isFinite(em.x) || !Number.isFinite(em.z)) continue;
          const intensity = clamp(em.intensity ?? 1.0, 0.25, 2.0);
          if (rng.next() > clamp(0.32 * intensity, 0.12, 0.72)) continue;
          const baseY = this.map.getHeightAtWorld(em.x, em.z);
          const kindLower = String(em.kind || 'steam').toLowerCase();
          const jx = clamp(em.x + rng.range(-0.42, 0.42), 2.0, WORLD_SIZE - 2.0);
          const jz = clamp(em.z + rng.range(-0.42, 0.42), 2.0, WORLD_SIZE - 2.0);

          if (kindLower.includes('flare') || kindLower.includes('ember')) {
            const life = rng.range(0.65, 1.15);
            this.effects.push({
              id: this._fxSeq++,
              type: 'bio_spark',
              x: jx,
              y: baseY + rng.range(3.6, 4.7),
              z: jz,
              radius: rng.range(0.22, 0.36) * Math.sqrt(intensity),
              color: em.color || '#ff8833',
              life,
              maxLife: life,
            });
          } else if (kindLower.includes('mist') || kindLower.includes('waterfall')) {
            const life = rng.range(1.0, 1.55);
            this.effects.push({
              id: this._fxSeq++,
              type: 'smoke',
              x: clamp(em.x + rng.range(-0.8, 0.8), 2.0, WORLD_SIZE - 2.0),
              y: baseY + rng.range(0.25, 1.05),
              z: clamp(em.z + rng.range(-0.8, 0.8), 2.0, WORLD_SIZE - 2.0),
              radius: rng.range(0.6, 1.0) * Math.sqrt(intensity),
              color: em.color || '#bfeaff',
              life,
              maxLife: life,
            });
          } else {
            const life = rng.range(0.85, 1.35);
            this.effects.push({
              id: this._fxSeq++,
              type: 'smoke',
              x: jx,
              y: baseY + rng.range(0.28, 0.88),
              z: jz,
              radius: rng.range(0.42, 0.76) * Math.sqrt(intensity),
              color: em.color || (kindLower.includes('tunnel') ? '#b8d0dc' : '#cde4f0'),
              life,
              maxLife: life,
            });
          }
        }
      }
    }
  },
};

function stepHoverTraffic(sim: Simulation, dt: number): void {
  const minBound = 6.0;
  const maxBound = WORLD_SIZE - 6.0;
  // 1. Multi-plane city-center flying hover-cars + sparse inter-city commuter airways (zero allocations)
  for (let i = 0; i < sim.hoverTraffic.length; i++) {
    const h = sim.hoverTraffic[i];
    if (h._mode === 'city_ring') {
      const ringOmega = h._ringOmega ?? 0;
      const rx = h._rx ?? 10;
      const rz = h._rz ?? 10;
      const hx = h._hx ?? WORLD_SIZE * 0.5;
      const hz = h._hz ?? WORLD_SIZE * 0.5;
      const ringCos = h._ringCos ?? 1;
      const ringSin = h._ringSin ?? 0;
      h._ringAngle = (h._ringAngle ?? 0) + ringOmega * dt;
      const cosA = Math.cos(h._ringAngle);
      const sinA = Math.sin(h._ringAngle);
      const lx = cosA * rx;
      const lz = sinA * rz;
      const dlx = -sinA * rx * ringOmega;
      const dlz = cosA * rz * ringOmega;
      h.x = clamp(hx + lx * ringCos - lz * ringSin, minBound, maxBound);
      h.z = clamp(hz + lx * ringSin + lz * ringCos, minBound, maxBound);
      h.vx = dlx * ringCos - dlz * ringSin;
      h.vz = dlx * ringSin + dlz * ringCos;
      h.yaw = Math.atan2(h.vx, h.vz);
      h.y =
        h._baseY +
        Math.sin(h._ringAngle * 2.0 + h._bobSeed) * (h._waveAmp || 0.3) +
        Math.sin(sim.time * 1.4 + h._bobSeed) * (h._bobAmp || 0.12);
    } else if (h._mode === 'city_shuttle') {
      const halfSpan = h._halfSpan ?? 20;
      const pos = (h._pos ?? 0) + (h._speed ?? 10) * dt;
      h._pos = pos > halfSpan ? pos - halfSpan * 2.0 : pos;
      h.x = clamp((h._hx ?? 0) + (h._ux ?? 1) * h._pos, minBound, maxBound);
      h.z = clamp((h._hz ?? 0) + (h._uz ?? 0) * h._pos, minBound, maxBound);
      h.y = h._baseY + Math.sin(sim.time * 1.6 + h._bobSeed) * (h._bobAmp || 0.12);
    } else if (h._mode === 'commuter') {
      let tProg = (h._tProg ?? 0) + (h._tRate ?? 0.1) * dt;
      if (tProg > 1.0) tProg -= 1.0;
      else if (tProg < 0.0) tProg += 1.0;
      h._tProg = tProg;
      h.x = clamp((h._ax ?? 0) + (h._dx ?? 0) * tProg, minBound, maxBound);
      h.z = clamp((h._az ?? 0) + (h._dz ?? 0) * tProg, minBound, maxBound);
      h.y = h._baseY + Math.sin(sim.time * 1.2 + h._bobSeed) * (h._bobAmp || 0.14);
    } else {
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      if (h.x > maxBound) h.x = minBound;
      else if (h.x < minBound) h.x = maxBound;
      if (h.z > maxBound) h.z = minBound;
      else if (h.z < minBound) h.z = maxBound;
      h.y = h._baseY + Math.sin(sim.time * 1.4 + h._bobSeed) * (h._bobAmp || 0.12);
    }
  }
}

function stepGroundTraffic(sim: Simulation, dt: number): void {
  const rng = sim._ambientRng;
  const biomes = sim.map.biomes;
  const walkGrid = sim.map.walkGrid;
  const buildingGrid = sim.pathfinder.buildingGrid;
  const craterDepth = sim.map.craterDepth;
  const unitMask = sim._ambientUnitMask;
  // 2. Two-way lane-offset ground cars following BIOME.ASPHALT network (O(1) unit yielding, zero allocations)
  const ch = sim.map.cornerHeights;
  const stride = MAP_SIZE + 1;
  const tVer = sim.terrainVersion ?? 0;
  const { roadWeights, roadCdf, occupied } = getOrBuildRoadTrafficCache(sim);

  for (let i = 0; i < sim.groundTraffic.length; i++) {
    const car = sim.groundTraffic[i];
    if (!car.alive) {
      car.respawnTimer -= dt;
      if (car.respawnTimer <= 0 && sim._roadSpawnTiles.length > 0) {
        const pick = sim._roadSpawnTiles[pickWeightedCdfIndex(roadCdf, rng.next())];
        const rtx = pick[0];
        const rtz = pick[1];
        car.tx = rtx;
        car.tz = rtz;
        car.nextTx = rtx;
        car.nextTz = rtz;
        for (let d = 0; d < 4; d++) {
          const nx = rtx + CARDINAL_DIRS[d][0];
          const nz = rtz + CARDINAL_DIRS[d][1];
          if (isAsphaltTile(biomes, walkGrid, buildingGrid, occupied, nx, nz)) {
            car.nextTx = nx;
            car.nextTz = nz;
            break;
          }
        }
        const dtx = car.nextTx - car.tx;
        const dtz = car.nextTz - car.tz;
        const laneOff = car.laneOffset ?? GROUND_LANE_OFFSET;
        car.x = clamp((rtx + 0.5) * TILE_SIZE - dtz * laneOff, 2.0, WORLD_SIZE - 2.0);
        car.z = clamp((rtz + 0.5) * TILE_SIZE + dtx * laneOff, 2.0, WORLD_SIZE - 2.0);
        car.y = sim.map.getHeightAtWorld(car.x, car.z);
        car.yaw = Math.atan2(dtx, dtz);
        car.alive = true;
        car._pauseTimer = 0;
      }
      continue;
    }

    // Check for deep crater ahead -> reverse cleanly
    const nextIdx = car.nextTz * MAP_SIZE + car.nextTx;
    if (
      (craterDepth && craterDepth[nextIdx] > 0.35) ||
      !isAsphaltTile(biomes, walkGrid, buildingGrid, occupied, car.nextTx, car.nextTz)
    ) {
      const prevTx = car.tx;
      const prevTz = car.tz;
      car.tx = car.nextTx;
      car.tz = car.nextTz;
      car.nextTx = prevTx;
      car.nextTz = prevTz;
      if (!isAsphaltTile(biomes, walkGrid, buildingGrid, occupied, car.nextTx, car.nextTz)) {
        car.nextTx = car.tx;
        car.nextTz = car.tz;
      }
    }

    // O(1) tile lookup to smoothly yield for combat units on the tile ahead
    const curCheckIdx = car.nextTz * MAP_SIZE + car.nextTx;
    if (unitMask[curCheckIdx] !== 0) {
      car._pauseTimer = 0.25;
      continue;
    }
    if (car._pauseTimer > 0) {
      car._pauseTimer = Math.max(0, car._pauseTimer - dt);
      continue;
    }

    const dirX = car.nextTx - car.tx;
    const dirZ = car.nextTz - car.tz;
    const laneOff = car.laneOffset ?? GROUND_LANE_OFFSET;
    const targetX = clamp((car.nextTx + 0.5) * TILE_SIZE - dirZ * laneOff, 2.0, WORLD_SIZE - 2.0);
    const targetZ = clamp((car.nextTz + 0.5) * TILE_SIZE + dirX * laneOff, 2.0, WORLD_SIZE - 2.0);
    const dx = targetX - car.x;
    const dz = targetZ - car.z;
    const dist = Math.hypot(dx, dz);

    if (dist <= 0.34 || (car.nextTx === car.tx && car.nextTz === car.tz)) {
      const curTx = car.nextTx;
      const curTz = car.nextTz;

      let straightTx = -1,
        straightTz = -1;
      let backTx = -1,
        backTz = -1;
      let turn0Tx = -1,
        turn0Tz = -1;
      let turn1Tx = -1,
        turn1Tz = -1;
      let turnCount = 0;

      for (let d = 0; d < 4; d++) {
        const ddx = CARDINAL_DIRS[d][0];
        const ddz = CARDINAL_DIRS[d][1];
        const ntx = curTx + ddx;
        const ntz = curTz + ddz;
        if (!isAsphaltTile(biomes, walkGrid, buildingGrid, occupied, ntx, ntz)) continue;
        const nIdx = ntz * MAP_SIZE + ntx;
        if (craterDepth && craterDepth[nIdx] > 0.35) continue;
        if (ddx === dirX && ddz === dirZ) {
          straightTx = ntx;
          straightTz = ntz;
        } else if (ddx === -dirX && ddz === -dirZ) {
          backTx = ntx;
          backTz = ntz;
        } else {
          if (turnCount === 0) {
            turn0Tx = ntx;
            turn0Tz = ntz;
          } else {
            turn1Tx = ntx;
            turn1Tz = ntz;
          }
          turnCount++;
        }
      }

      let chosenTx = curTx;
      let chosenTz = curTz;
      const straightW = straightTx >= 0 ? Math.max(1, roadWeights[straightTz * MAP_SIZE + straightTx] || 1) : 0;
      const turn0W = turnCount > 0 ? Math.max(1, roadWeights[turn0Tz * MAP_SIZE + turn0Tx] || 1) : 0;
      const turn1W = turnCount > 1 ? Math.max(1, roadWeights[turn1Tz * MAP_SIZE + turn1Tx] || 1) : 0;
      const maxTurnW = Math.max(turn0W, turn1W);
      const keepStraightChance = straightW >= maxTurnW ? 0.84 : 0.62;
      if (straightTx >= 0 && (turnCount === 0 || rng.next() < keepStraightChance)) {
        chosenTx = straightTx;
        chosenTz = straightTz;
      } else if (turnCount > 0) {
        if (turnCount === 1 || rng.next() < turn0W / Math.max(1, turn0W + turn1W)) {
          chosenTx = turn0Tx;
          chosenTz = turn0Tz;
        } else {
          chosenTx = turn1Tx;
          chosenTz = turn1Tz;
        }
      } else if (straightTx >= 0) {
        chosenTx = straightTx;
        chosenTz = straightTz;
      } else {
        // Check Sector Edge Blast Portals: wrap dead-end border commuters seamlessly to another portal
        const edgePortals = (sim.map as { edgePortals?: Array<{ tx?: number; tz?: number }> } | undefined)?.edgePortals;
        let wrapped = false;
        if (Array.isArray(edgePortals) && edgePortals.length >= 2) {
          let curPortalIdx = -1;
          for (let p = 0; p < edgePortals.length; p++) {
            const ep = edgePortals[p];
            if (
              ep &&
              typeof ep.tx === 'number' &&
              typeof ep.tz === 'number' &&
              (ep.tx - curTx) * (ep.tx - curTx) + (ep.tz - curTz) * (ep.tz - curTz) <= 12.25
            ) {
              curPortalIdx = p;
              break;
            }
          }
          if (curPortalIdx >= 0) {
            let destIdx = rng.int(0, edgePortals.length - 1);
            if (destIdx === curPortalIdx) destIdx = (destIdx + 1) % edgePortals.length;
            const dest = edgePortals[destIdx];
            if (dest && typeof dest.tx === 'number' && typeof dest.tz === 'number') {
              let ntx = dest.tx;
              let ntz = dest.tz;
              for (let d = 0; d < 4; d++) {
                const candX = dest.tx + CARDINAL_DIRS[d][0];
                const candZ = dest.tz + CARDINAL_DIRS[d][1];
                if (isAsphaltTile(biomes, walkGrid, buildingGrid, occupied, candX, candZ)) {
                  ntx = candX;
                  ntz = candZ;
                  break;
                }
              }
              car.tx = dest.tx;
              car.tz = dest.tz;
              car.nextTx = ntx;
              car.nextTz = ntz;
              car.x = clamp((dest.tx + 0.5) * TILE_SIZE, 2.0, WORLD_SIZE - 2.0);
              car.z = clamp((dest.tz + 0.5) * TILE_SIZE, 2.0, WORLD_SIZE - 2.0);
              car.y = sim.map.getHeightAtWorld(car.x, car.z);
              car.yaw = Math.atan2(ntx - dest.tx, ntz - dest.tz);
              wrapped = true;
            }
          }
        }
        if (!wrapped) {
          if (backTx >= 0) {
            chosenTx = backTx;
            chosenTz = backTz;
          }
          car.tx = curTx;
          car.tz = curTz;
          car.nextTx = chosenTx;
          car.nextTz = chosenTz;
        }
        continue;
      }

      car.tx = curTx;
      car.tz = curTz;
      car.nextTx = chosenTx;
      car.nextTz = chosenTz;
    } else {
      const step = Math.min(dist, car.speed * dt);
      car.x = clamp(car.x + (dx / dist) * step, 2.0, WORLD_SIZE - 2.0);
      car.z = clamp(car.z + (dz / dist) * step, 2.0, WORLD_SIZE - 2.0);
      const cTx = Math.floor(car.x / TILE_SIZE);
      const cTz = Math.floor(car.z / TILE_SIZE);
      const tIdx = cTz * MAP_SIZE + cTx;
      if (!(ch && car._hTileIdx === tIdx && car._hVer === tVer)) {
        car.y = sim.map.getHeightAtWorld(car.x, car.z);
        if (ch) {
          const c0 = cTz * stride + cTx;
          const y00 = ch[c0];
          if (y00 === ch[c0 + 1] && y00 === ch[c0 + stride] && y00 === ch[c0 + stride + 1]) {
            car._hTileIdx = tIdx;
            car._hVer = tVer;
          } else {
            car._hTileIdx = -1;
          }
        }
      }
      const desiredYaw = Math.atan2(dx, dz);
      car.yaw = lerpAngle(car.yaw, desiredYaw, clamp(10.0 * dt, 0, 1));
    }
  }
}

function stepPedestrians(sim: Simulation, dt: number): void {
  const rng = sim._ambientRng;
  const biomes = sim.map.biomes;
  const ch = sim.map.cornerHeights;
  const stride = MAP_SIZE + 1;
  const tVer = sim.terrainVersion ?? 0;
  // 3. Pedestrians strolling sidewalks & sprinting away when panicking (zero allocations)
  for (let i = 0; i < sim.civilians.length; i++) {
    const c = sim.civilians[i];
    // Spawn yaw is unwrapped until the first step. After that only a
    // change in velocity needs a new heading. Alerts set both together.
    let headingChanged = c._hTileIdx === undefined;
    if (c.panicking) {
      c.panicTimer -= dt;
      c.speed = 4.5;
      if (c.panicTimer <= 0) {
        c.panicking = false;
        c.panicTimer = 0;
        c.speed = c._baseSpeed;
        const vLen = Math.hypot(c.vx, c.vz) || 1;
        c.vx = (c.vx / vLen) * c.speed;
        c.vz = (c.vz / vLen) * c.speed;
        headingChanged = true;
      }
    } else {
      c._turnTimer -= dt;
      if (c._turnTimer <= 0) {
        c._turnTimer = rng.range(3.0, 7.0);
        const ang = c.yaw + rng.range(-1.2, 1.2);
        c.vx = Math.sin(ang) * c.speed;
        c.vz = Math.cos(ang) * c.speed;
        headingChanged = true;
      }
    }

    const nx = clamp(c.x + c.vx * dt, 3.0, WORLD_SIZE - 3.0);
    const nz = clamp(c.z + c.vz * dt, 3.0, WORLD_SIZE - 3.0);
    const nTx = Math.floor(nx / TILE_SIZE);
    const nTz = Math.floor(nz / TILE_SIZE);
    const nIdx = nTz * MAP_SIZE + nTx;
    const nBiome = biomes[nIdx];
    const canStep =
      sim.pathfinder._isTileWalkableFast(nTx, nTz, -1, 0) &&
      nBiome !== BIOME.SEEP &&
      (c.panicking || nBiome !== BIOME.ASPHALT);

    if (canStep) {
      c.x = nx;
      c.z = nz;
      if (!(ch && c._hTileIdx === nIdx && c._hVer === tVer)) {
        c.y = sim.map.getHeightAtWorld(c.x, c.z);
        if (ch) {
          const c0 = nTz * stride + nTx;
          const y00 = ch[c0];
          if (y00 === ch[c0 + 1] && y00 === ch[c0 + stride] && y00 === ch[c0 + stride + 1]) {
            c._hTileIdx = nIdx;
            c._hVer = tVer;
          } else {
            c._hTileIdx = -1;
          }
        }
      }
    } else {
      const turnAng = c.yaw + (rng.next() < 0.5 ? 1.57 : -1.57) + rng.range(-0.4, 0.4);
      c.vx = Math.sin(turnAng) * c.speed;
      c.vz = Math.cos(turnAng) * c.speed;
      headingChanged = true;
    }

    if (headingChanged) c.yaw = Math.atan2(c.vx, c.vz);
    c.bobPhase += dt * (c.panicking ? 15.0 : 8.5);
  }
}
