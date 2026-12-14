/**
 * Graph-driven link dressing & bridge-shaped prop placement (#44, #45, #52).
 * Strictly independent of src/engine, src/ui, and src/ai.
 *
 * Pylons, pipe pieces and pipe bridges are not searched for here: the graph stage chose their sites
 * (`planUtilityDressing`) and dropped the links it could not dress, so this module only places them.
 * District skirts, gateway signs and highway dressing follow the worldGraph link classes.
 */

import { maglevClearance } from './maglevClearance.js';
import {
  BIOME,
  getBridgeEndpoints,
  isInsideSpawnBuildZone,
  minDistToSpawns,
  type GameMapLike,
  type MapProp,
  type UtilityPlan,
  type UtilityPlanSite,
} from './constants.js';

const DEFAULT_GRID_SIZE = 192;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
import { sqrtApprox, unitDir, vectorToYaw, yawToDir } from './direction.js';
import { isNearMajorRoadStructure } from './networkPlanning.js';
import { findArterialJunctions, findDistrictHighwayEntries, findHighwayJunctions } from './worldGraph.js';
import {
  GATEWAY_SIGN_MOUNT_TYPES,
  buildLinkCoreMask,
  canPlaceOnSurface,
  isNearBridgeOrSalvage,
  pushCatenaryLink,
  type PlacementSurface,
  type VignettePlacementContext,
} from './propPlacement.js';
import { SOLARPUNK_SKIRT_DEPOT_POOLS, isSolarpunkMap } from './solarpunkPools.js';

function buildSpiralOffsets(maxRadius: number): Array<[number, number]> {
  const offsets: Array<[number, number]> = [];
  for (let dz = -maxRadius; dz <= maxRadius; dz++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      if (dx * dx + dz * dz <= maxRadius * maxRadius) {
        offsets.push([dx, dz]);
      }
    }
  }
  offsets.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
  return offsets;
}

const OFFSETS_R4 = buildSpiralOffsets(4);

/**
 * Place `highwayCloverleaf` props strictly at `worldGraph` highway junctions (#44) that no
 * `highway_interchange` scene holds. `ruinedOverpass` belongs to the `severed_overpass` scene kit and
 * `pipeBridge` to the utility plan (`placePlannedUtilityProps`).
 */
export function placeGraphBridgeProps(ctx: VignettePlacementContext): void {
  const { map, districtTileIndex } = ctx;
  if (isSolarpunkMap(map)) return;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;

  // The severed overpass is dressed by its scene kit (`severed_overpass`), and a junction that holds a
  // `highway_interchange` scene already has that kit's cloverleaf: each has exactly one owner.
  const severedSite = map.severedOverpass ?? null;
  const interchangeSites = (map.sceneSites || []).filter((s) => s.kitId === 'highway_interchange');

  // highwayCloverleaf: ONLY at junctions of two highway links
  const junctions = findHighwayJunctions(graph, { minHubDist: 12, minSpacing: 22 });
  let cloverleafCount = interchangeSites.length;
  for (let ji = 0; ji < junctions.length && cloverleafCount < 3 && map.props.length < ctx.maxPropCap; ji++) {
    const j = junctions[ji];
    if (j.tx < 6 || j.tx >= gridSize - 6 || j.tz < 6 || j.tz >= gridSize - 6) continue;
    if (minDistToSpawns(j.tx, j.tz, map.spawns) < 20) continue;
    if (districtTileIndex[j.tz * gridSize + j.tx] >= 0) continue;
    if (isNearMajorRoadStructure(map, j.tx, j.tz, 8)) continue;
    if (severedSite && Math.hypot(j.tx - severedSite.tx, j.tz - severedSite.tz) < 16) continue;
    if (interchangeSites.some((s) => (j.tx - s.tx) ** 2 + (j.tz - s.tz) ** 2 < 24 * 24)) continue;

    for (let oi = 0; oi < OFFSETS_R4.length; oi++) {
      const [ox, oz] = OFFSETS_R4[oi];
      const candX = j.tx + ox;
      const candZ = j.tz + oz;
      if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
      if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
      if (!canPlaceOnSurface(ctx, 'highwayCloverleaf', candX, candZ, 'land', { minSpawnDist: 18 })) continue;
      if (!ctx.farEnough('highwayCloverleaf', candX, candZ, 24)) continue;
      if (ctx.registerProp('highwayCloverleaf', candX, candZ, 0.98, 1.14, j.yaw, 0.04)) {
        cloverleafCount++;
        break;
      }
    }
  }
}

const PLANNED_SCALE: Record<UtilityPlanSite['type'], readonly [number, number]> = {
  pipeBridge: [0.96, 1.1],
  utilityPowerPylon: [0.98, 1.12],
  pipelineSegmentRun: [0.96, 1.08],
  pipelineJunctionValve: [0.96, 1.08],
};

/**
 * Place every planned utility prop (#45) at its planned tile, pipe bridges in the `network_bridges`
 * stage and pylons and pipe pieces in `network_utility`, then hang catenary spans between neighbouring
 * pylons of each power link. `place` must not refuse a site: the plan already cleared it.
 */
export function placePlannedUtilityProps(
  map: GameMapLike,
  plan: UtilityPlan,
  place: (
    site: UtilityPlanSite,
    stage: 'network_bridges' | 'network_utility',
    scaleMin: number,
    scaleMax: number
  ) => MapProp
): void {
  const placed: Array<MapProp | null> = plan.sites.map(() => null);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < plan.sites.length; i++) {
      const site = plan.sites[i];
      const isBridge = site.type === 'pipeBridge';
      if ((pass === 0) !== isBridge) continue;
      const [lo, hi] = PLANNED_SCALE[site.type];
      placed[i] = place(site, isBridge ? 'network_bridges' : 'network_utility', lo, hi);
    }
  }
  // A link a scene tap split is refitted on top of its first run, so two runs can share a span: draw it once.
  const spans = new Set<number>();
  for (let r = 0; r < plan.powerRuns.length; r++) {
    const run = plan.powerRuns[r];
    for (let k = 1; k < run.length; k++) {
      const a = placed[run[k - 1]];
      const b = placed[run[k]];
      if (!a || !b || a === b) continue;
      const lo = Math.min(run[k - 1], run[k]);
      const hi = Math.max(run[k - 1], run[k]);
      if (spans.has(lo * 65536 + hi)) continue;
      spans.add(lo * 65536 + hi);
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      if (span < 6 || span > 48) continue;
      pushCatenaryLink(
        map,
        { x: a.x, y: a.y + 4.1 * a.scale, z: a.z },
        { x: b.x, y: b.y + 4.1 * b.scale, z: b.z },
        clampInt(Math.round(span * 8) / 100, 0.65, 1.9),
        'power'
      );
    }
  }
}

function tryPlaceDressingProp(
  ctx: VignettePlacementContext,
  type: string,
  tx: number,
  tz: number,
  surface: PlacementSurface,
  scaleMin: number,
  scaleMax: number,
  yaw: number | null,
  options: {
    minSpawnDist?: number;
    allowNearBridge?: boolean;
    allowOnBridgeDeck?: boolean;
    allowOnLane?: boolean;
    jitter?: number;
    minPeerDist?: number;
    stage?: string;
  } = {}
): MapProp | null {
  const rx = Math.round(tx);
  const rz = Math.round(tz);
  if (!canPlaceOnSurface(ctx, type, rx, rz, surface, options)) return null;
  if (options.minPeerDist && !ctx.farEnough(type, rx, rz, options.minPeerDist)) return null;
  return ctx.registerProp(type, rx, rz, scaleMin, scaleMax, yaw, options.jitter ?? 0.08, options.stage);
}

/** Road direction at a tile from nearby asphalt: unit forward vector and its stored yaw. */
function computeRoadDir(
  biomes: Uint8Array,
  gridSize: number,
  tx: number,
  tz: number
): { fx: number; fz: number; yaw: number } {
  const isRoad = (x: number, z: number): boolean =>
    x >= 0 && x < gridSize && z >= 0 && z < gridSize && biomes[z * gridSize + x] === BIOME.ASPHALT;
  let sx = 0;
  let sz = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (!isRoad(tx + dx, tz + dz)) continue;
      const dot = dx + dz * 0.001 >= 0 ? 1 : -1;
      sx += dx * dot;
      sz += dz * dot;
    }
  }
  if (sx * sx + sz * sz < 0.01) return { fx: 0, fz: 1, yaw: 0 };
  const [fx, fz] = unitDir(sx, sz);
  return { fx, fz, yaw: vectorToYaw(sx, sz) };
}

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

interface SampledUtilityNode {
  tx: number;
  tz: number;
  /** Stored render angle of `(fx, fz)`. */
  yaw: number;
  /** Unit forward vector of the segment. */
  fx: number;
  fz: number;
  isBend: boolean;
}

function sampleLinkBendsAndSpacing(
  path: ReadonlyArray<readonly [number, number]>,
  spacing: number
): SampledUtilityNode[] {
  if (path.length < 2) return [];
  const out: SampledUtilityNode[] = [];
  let sinceLast = spacing;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = sqrtApprox(dx * dx + dz * dz);
    if (segLen < 0.5) continue;
    const yaw = vectorToYaw(dx, dz);
    const fx = dx / segLen;
    const fz = dz / segLen;

    let isBend = false;
    if (i > 0) {
      const [px, pz] = path[i - 1];
      const pdx = ax - px;
      const pdz = az - pz;
      const plen = sqrtApprox(pdx * pdx + pdz * pdz);
      if (plen > 0.5) {
        const dot = (pdx * dx + pdz * dz) / (plen * segLen);
        if (dot < 0.94) isBend = true;
      }
    }

    if (isBend || i === 0) {
      out.push({ tx: Math.round(ax), tz: Math.round(az), yaw, fx, fz, isBend });
      sinceLast = 0;
    }

    let d = spacing - sinceLast;
    while (d < segLen - 1.5) {
      const t = d / segLen;
      out.push({
        tx: Math.round(ax + dx * t),
        tz: Math.round(az + dz * t),
        yaw,
        fx,
        fz,
        isBend: false,
      });
      d += spacing;
    }
    sinceLast = segLen - (d - spacing);
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  const [lfx, lfz] = unitDir(last[0] - prev[0], last[1] - prev[1]);
  out.push({
    tx: Math.round(last[0]),
    tz: Math.round(last[1]),
    yaw: vectorToYaw(last[0] - prev[0], last[1] - prev[1]),
    fx: lfx,
    fz: lfz,
    isBend: false,
  });
  return out;
}

export function placeDistrictGateways(ctx: VignettePlacementContext, repair: boolean): void {
  const { map } = ctx;
  const solarpunk = isSolarpunkMap(map);
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const districts = map.urbanDistricts || [];
  if (districts.length === 0) return;

  const entryOverheadProp = solarpunk ? 'spVinePergolaArch' : 'highwayGantrySpan';
  const entrySideProp = solarpunk ? 'spBotanicalSignpost' : 'cantileverSignMast';

  // The final pass replaces only signs lost to the rail sweep and uses its
  // own RNG. Changing street furniture cannot reshuffle the district lots.
  const fitsGateway = (tx: number, tz: number) => {
    if (!repair) return true;
    const { x, z } = map.tileToWorld(tx, tz);
    return maglevClearance(map.maglevRoute, x, z) >= 2.51;
  };
  // 1. Gateway sign mount at EVERY highway link entry to a district
  const entries = findDistrictHighwayEntries(map.worldGraph, districts);
  const hasSignageMountNear = (tx: number, tz: number, radiusTiles: number): boolean => {
    const w = map.tileToWorld(tx, tz);
    const rWorldSq = radiusTiles * (map.tileSize || 2) * (radiusTiles * (map.tileSize || 2));
    for (let i = 0; i < map.props.length; i++) {
      const p = map.props[i];
      if (!GATEWAY_SIGN_MOUNT_TYPES.has(p.type)) continue;
      const dx = p.x - w.x;
      const dz = p.z - w.z;
      if (dx * dx + dz * dz <= rWorldSq && (!repair || maglevClearance(map.maglevRoute, p.x, p.z) >= 2.25)) return true;
    }
    return false;
  };

  for (let ei = 0; ei < entries.length && map.props.length < ctx.maxPropCap; ei++) {
    const entry = entries[ei];
    if (hasSignageMountNear(entry.tx, entry.tz, repair ? 6.35 : 4.2)) continue;

    const [fx, fz] = yawToDir(entry.yaw);
    const px = fz;
    const pz = -fx;

    const overheadAt = (cx: number, cz: number, minPeerDist: number) =>
      tryPlaceDressingProp(ctx, entryOverheadProp, cx, cz, 'asphalt_overhead', 0.98, 1.1, entry.yaw, {
        minSpawnDist: 6.0,
        allowNearBridge: true,
        minPeerDist,
        stage: 'highway_dressing',
      });
    let placed: MapProp | null = null;
    for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      for (const lat of [0, 1, -1]) {
        const cx = clampInt(Math.round(entry.tx + fx * step + px * lat), 2, gridSize - 3);
        const cz = clampInt(Math.round(entry.tz + fz * step + pz * lat), 2, gridSize - 3);
        if (!fitsGateway(cx, cz)) continue;
        placed = overheadAt(cx, cz, 2.5);
        if (placed) break;
      }
      if (placed) break;
    }

    if (!placed) {
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
        for (const side of [1, -1]) {
          for (const lat of [2, 3, 4]) {
            const cx = clampInt(Math.round(entry.tx + fx * step + px * side * lat), 2, gridSize - 3);
            const cz = clampInt(Math.round(entry.tz + fz * step + pz * side * lat), 2, gridSize - 3);
            if (!fitsGateway(cx, cz)) continue;
            placed = tryPlaceDressingProp(ctx, entrySideProp, cx, cz, 'land', 0.96, 1.1, entry.yaw, {
              minSpawnDist: 6.0,
              allowNearBridge: true,
              allowOnLane: true,
              minPeerDist: 2.5,
              stage: 'highway_dressing',
            });
            if (placed) break;
          }
          if (placed) break;
        }
        if (placed) break;
      }
    }

    // Final fallback when a highway curves immediately at a bridge/scene footprint around the entry
    // point: rings out to 6 tiles (an entry on a long bridge deck has nothing closer), kept within
    // 6.4 tiles of the entry.
    if (!placed) {
      for (let rad = 1; rad <= 6 && !placed; rad++) {
        for (let dz = -rad; dz <= rad && !placed; dz++) {
          for (let dx = -rad; dx <= rad && !placed; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad || dx * dx + dz * dz > 6.4 * 6.4) continue;
            const cx = clampInt(entry.tx + dx, 2, gridSize - 3);
            const cz = clampInt(entry.tz + dz, 2, gridSize - 3);
            if (!fitsGateway(cx, cz)) continue;
            placed =
              overheadAt(cx, cz, 2.0) ??
              tryPlaceDressingProp(ctx, entrySideProp, cx, cz, 'land', 0.96, 1.1, entry.yaw, {
                minSpawnDist: 6.0,
                allowNearBridge: true,
                allowOnLane: true,
                minPeerDist: 2.0,
                stage: 'highway_dressing',
              });
          }
        }
      }
    }
  }
}

export function placeDistrictSkirtsAndGateways(ctx: VignettePlacementContext): void {
  const { map, rng, occupied } = ctx;
  const solarpunk = isSolarpunkMap(map);
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const districts = map.urbanDistricts || [];
  if (districts.length === 0) return;

  placeDistrictGateways(ctx, false);
  // 2. Outward perimeter skirts around each district (car parks, depots, outward billboards)
  const linkCoreMask = ctx.linkCoreMask ?? (ctx.linkCoreMask = buildLinkCoreMask(map));
  const sectorCount = 12;
  const twoPi = Math.PI * 2;
  const { biomes } = map;

  for (let di = 0; di < districts.length && map.props.length < ctx.maxPropCap; di++) {
    const d = districts[di];
    const rMin = d.radius + 0.25;
    const rMax = d.radius + 1.8;
    const rMin2 = rMin * rMin;
    const rMax2 = rMax * rMax;

    const sectorBuckets: Array<Array<{ tx: number; tz: number; adjRoad: boolean; outYaw: number }>> = Array.from(
      { length: sectorCount },
      () => []
    );

    const x0 = clampInt(Math.floor(d.cx - rMax), 3, gridSize - 4);
    const x1 = clampInt(Math.ceil(d.cx + rMax), 3, gridSize - 4);
    const z0 = clampInt(Math.floor(d.cz - rMax), 3, gridSize - 4);
    const z1 = clampInt(Math.ceil(d.cz + rMax), 3, gridSize - 4);

    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - d.cx;
        const dz = tz - d.cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < rMin2 || d2 > rMax2) continue;
        const idx = tz * gridSize + tx;
        if (occupied.has(idx) || linkCoreMask[idx]) continue;
        if (biomes[idx] !== BIOME.DIRT && biomes[idx] !== BIOME.MARSH) continue;
        const outYaw = vectorToYaw(dx, dz);
        const normAng = ((outYaw % twoPi) + twoPi) % twoPi;
        const secIdx = Math.min(sectorCount - 1, Math.floor((normAng / twoPi) * sectorCount));
        let adjRoad = false;
        for (let k = 0; k < CARDINAL_4.length; k++) {
          const nx = tx + CARDINAL_4[k][0];
          const nz = tz + CARDINAL_4[k][1];
          if (nx >= 0 && nx < gridSize && nz >= 0 && nz < gridSize && biomes[nz * gridSize + nx] === BIOME.ASPHALT) {
            adjRoad = true;
            break;
          }
        }
        sectorBuckets[secIdx].push({ tx, tz, adjRoad, outYaw });
      }
    }

    const depotPool = solarpunk
      ? d.kind === 'industrial_hub'
        ? SOLARPUNK_SKIRT_DEPOT_POOLS.industrial_hub
        : d.kind === 'bio_civic'
          ? SOLARPUNK_SKIRT_DEPOT_POOLS.bio_civic
          : SOLARPUNK_SKIRT_DEPOT_POOLS.megacity_core
      : d.kind === 'industrial_hub'
        ? ['cargoContainerYard', 'freightSiloRow', 'cyberCrateCluster', 'storageTankCluster']
        : d.kind === 'bio_civic'
          ? ['solarMarketCanopy', 'waterTankGantry', 'vendingKioskRow', 'cyberCrateCluster']
          : ['transitHubPavilion', 'vendingKioskRow', 'cyberCrateCluster', 'fuelCanopyBay'];

    const skirtVehicle = solarpunk ? 'spSolarCargoTrike' : 'parkedCar';
    const skirtLamp = solarpunk ? 'spArtNouveauLamp' : 'streetLamp';

    let skirtPlaced = 0;
    const skirtTarget = 14;
    for (let si = 0; si < sectorCount && skirtPlaced < skirtTarget && map.props.length < ctx.maxPropCap; si++) {
      const cands = sectorBuckets[si];
      if (cands.length === 0) continue;
      // Prefer road-adjacent tiles for car parks & billboards
      cands.sort((a, b) => Number(b.adjRoad) - Number(a.adjRoad) || a.tz * gridSize + a.tx - (b.tz * gridSize + b.tx));

      const mode = si % 3; // 0 = car park, 1 = outward-facing billboard, 2 = depot/billboard mix
      for (let ci = 0; ci < cands.length; ci++) {
        const c = cands[ci];
        let prop: MapProp | null = null;
        if (mode === 0) {
          prop = tryPlaceDressingProp(ctx, skirtVehicle, c.tx, c.tz, 'land', 0.94, 1.12, c.outYaw + Math.PI * 0.5, {
            minSpawnDist: 11.5,
            minPeerDist: 2.8,
            stage: 'district_skirt',
          });
          if (prop) {
            // Pair car park with a second car or curb streetLamp nearby
            const alt = cands.find((o) => o !== c && (o.tx - c.tx) ** 2 + (o.tz - c.tz) ** 2 >= 1.5 * 1.5);
            if (alt) {
              const buddy = rng.next() < 0.6 ? skirtVehicle : skirtLamp;
              if (
                tryPlaceDressingProp(ctx, buddy, alt.tx, alt.tz, 'land', 0.92, 1.1, c.outYaw, {
                  minSpawnDist: 11.5,
                  minPeerDist: 2.5,
                  stage: 'district_skirt',
                })
              ) {
                skirtPlaced++;
              }
            }
          }
        } else if (mode === 1) {
          const bbType = solarpunk
            ? si % 6 === 1
              ? 'spCivicMosaicArch'
              : si % 6 === 4
                ? 'spNoticeBoard'
                : 'spNoticeBoard'
            : si % 6 === 1
              ? 'holoBillboard'
              : si % 6 === 4
                ? 'neonBillboardStack'
                : 'holoBillboard';
          prop = tryPlaceDressingProp(ctx, bbType, c.tx, c.tz, 'land', 0.95, 1.14, c.outYaw, {
            minSpawnDist: 11.5,
            minPeerDist: 4.0,
            stage: 'district_skirt',
          });
        } else {
          const depType = depotPool[(si + di) % depotPool.length];
          prop = tryPlaceDressingProp(ctx, depType, c.tx, c.tz, 'land', 0.94, 1.12, c.outYaw, {
            minSpawnDist: 11.5,
            minPeerDist: 4.0,
            stage: 'district_skirt',
          });
        }
        if (prop) {
          skirtPlaced++;
          break;
        }
      }
    }
  }
}

/**
 * Dress major highways, arterial junctions, tracks, maglev routes, and bridges by worldGraph link class (#52).
 */
export function populateHighwayAndBridgeDressing(ctx: VignettePlacementContext): void {
  const { map, rng, districtTileIndex } = ctx;
  const solarpunk = isSolarpunkMap(map);
  const { biomes, walkGrid } = map;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;

  const pViaductDeck = solarpunk ? 'spTimberFootbridge' : 'viaductDeck';
  const pViaductPier = solarpunk ? 'spStoneArchBridgePylon' : 'viaductPier';
  const pInterchangeRamp = solarpunk ? 'spTimberFootbridge' : 'interchangeRamp';
  const pReflectorRow = solarpunk ? 'spSolarBollardRow' : 'reflectorPostRow';
  const pCausewayCulvert = solarpunk ? 'spTimberFootbridge' : 'causewayCulvert';
  const pBridgeAbutment = solarpunk ? 'spStoneArchBridgePylon' : 'bridgeAbutmentWall';
  const pBridgePylon = solarpunk ? 'spStoneArchBridgePylon' : 'bridgeSuspensionPylon';
  const pBridgePier = solarpunk ? 'spCanalMarkerPost' : 'bridgePierColumn';
  const pHwLight = solarpunk ? 'spArtNouveauLamp' : 'highwayLightPylon';
  const pHwGuardrail = solarpunk ? 'spSolarBollardRow' : 'roadsideGuardrail';
  const pHwSoundWall = solarpunk ? 'spAmphoraPlanters' : 'highwaySoundWall';
  const pHwSignMast = solarpunk ? 'spBotanicalSignpost' : 'cantileverSignMast';
  const pHwBarrier = solarpunk ? 'spPergolaBench' : 'jerseyBarrierRun';
  const pHwGantry = solarpunk ? 'spVinePergolaArch' : 'highwayGantrySpan';
  const pHwLantern = solarpunk ? 'spCivicMosaicArch' : 'neonLanternArch';
  const pCrosswalk = solarpunk ? 'spVinePergolaArch' : 'crosswalkSignalArch';
  const pStreetLamp = solarpunk ? 'spArtNouveauLamp' : 'streetLamp';
  const pAltSign = solarpunk ? 'spNoticeBoard' : 'neonSign';

  // 1. Bridgehead Abutments, Suspension Pylons, Channel Pier Columns, Viaducts & Causeways (#52, #71)
  const bridges = [
    ...(Array.isArray(map.bridges) ? map.bridges : []),
    ...(Array.isArray(map.viaducts) ? map.viaducts : []),
  ];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const { ax, az, bx, bz } = getBridgeEndpoints(br);
    const hasAxis = bx !== ax || bz !== az;
    const yaw = br.yaw ?? vectorToYaw(bx - ax, bz - az);
    const [fx, fz] = hasAxis ? unitDir(bx - ax, bz - az) : yawToDir(yaw);
    const px = fz;
    const pz = -fx;
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const p1x = ax + (bx - ax) * 0.35;
    const p1z = az + (bz - az) * 0.35;
    const p2x = ax + (bx - ax) * 0.65;
    const p2z = az + (bz - az) * 0.65;

    if (br.kind === 'viaduct') {
      for (const [dx, dz] of [
        [mx, mz],
        [p1x, p1z],
        [p2x, p2z],
      ]) {
        tryPlaceDressingProp(ctx, pViaductDeck, dx, dz, 'asphalt_overhead', 0.98, 1.04, yaw, {
          minSpawnDist: 10.0,
          allowNearBridge: true,
          allowOnBridgeDeck: true,
          minPeerDist: 2.8,
          jitter: 0,
          stage: 'highway_dressing',
        });
      }
      for (const [sx, sz] of [
        [mx + px * 2.4, mz + pz * 2.4],
        [mx - px * 2.4, mz - pz * 2.4],
        [p1x + px * 2.4, p1z + pz * 2.4],
        [p2x - px * 2.4, p2z - pz * 2.4],
      ]) {
        if (
          !tryPlaceDressingProp(ctx, pViaductPier, sx, sz, 'bank', 0.96, 1.08, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 3.5,
            stage: 'highway_dressing',
          })
        ) {
          tryPlaceDressingProp(ctx, pViaductPier, sx, sz, 'water_or_seep', 0.96, 1.08, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 3.5,
            stage: 'highway_dressing',
          });
        }
      }
      for (const [rx, rz] of [
        [ax - fx * 1.5, az - fz * 1.5],
        [bx + fx * 1.5, bz + fz * 1.5],
      ]) {
        tryPlaceDressingProp(ctx, pInterchangeRamp, rx, rz, 'asphalt_overhead', 0.96, 1.04, yaw, {
          minSpawnDist: 10.0,
          allowNearBridge: true,
          allowOnBridgeDeck: true,
          minPeerDist: 4.0,
          jitter: 0,
          stage: 'highway_dressing',
        });
      }
      for (const [ex, ez, dir] of [
        [ax, az, -1],
        [bx, bz, 1],
      ]) {
        for (const side of [1, -1]) {
          tryPlaceDressingProp(
            ctx,
            pReflectorRow,
            ex + px * side * 2.1 + fx * dir * 1.5,
            ez + pz * side * 2.1 + fz * dir * 1.5,
            'land',
            0.96,
            1.04,
            yaw,
            {
              minSpawnDist: 10.0,
              allowNearBridge: true,
              minPeerDist: 3.5,
              stage: 'highway_dressing',
            }
          );
        }
      }
      continue;
    }

    if (br.kind === 'causeway') {
      for (const [cx, cz] of [
        [mx, mz],
        [p1x, p1z],
        [p2x, p2z],
      ]) {
        if (
          !tryPlaceDressingProp(ctx, pCausewayCulvert, cx, cz, 'asphalt_overhead', 0.98, 1.04, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            allowOnBridgeDeck: true,
            minPeerDist: 3.5,
            jitter: 0,
            stage: 'highway_dressing',
          })
        ) {
          tryPlaceDressingProp(ctx, pCausewayCulvert, cx, cz, 'water_or_seep', 0.98, 1.04, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            allowOnBridgeDeck: true,
            minPeerDist: 3.5,
            jitter: 0,
            stage: 'highway_dressing',
          });
        }
      }
    }

    for (const [ex, ez, dir] of [
      [ax, az, -1],
      [bx, bz, 1],
    ]) {
      for (const side of [1, -1]) {
        let placedAbutment = false;
        for (const back of [0, 1, 2, -1]) {
          for (const lat of [2.4, 3.2]) {
            if (
              tryPlaceDressingProp(
                ctx,
                pBridgeAbutment,
                ex + px * side * lat + fx * dir * back,
                ez + pz * side * lat + fz * dir * back,
                'bank',
                0.96,
                1.1,
                yaw,
                {
                  allowNearBridge: true,
                  minPeerDist: 3.5,
                  stage: 'highway_dressing',
                }
              )
            ) {
              placedAbutment = true;
              break;
            }
          }
          if (placedAbutment) break;
        }
        tryPlaceDressingProp(
          ctx,
          pReflectorRow,
          ex + px * side * 2.1 + fx * dir * 2.5,
          ez + pz * side * 2.1 + fz * dir * 2.5,
          'land',
          0.95,
          1.05,
          yaw,
          {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 4.0,
            stage: 'highway_dressing',
          }
        );
      }
    }

    if (br.kind === 'causeway') continue;

    for (const [sx, sz] of [
      [p1x + px * 2.5, p1z + pz * 2.5],
      [p2x - px * 2.5, p2z - pz * 2.5],
    ]) {
      if (
        !tryPlaceDressingProp(ctx, pBridgePylon, sx, sz, 'bank', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
          stage: 'highway_dressing',
        })
      ) {
        tryPlaceDressingProp(ctx, pBridgePylon, sx, sz, 'water_or_seep', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
          stage: 'highway_dressing',
        });
      }
    }
    if (
      !tryPlaceDressingProp(ctx, pBridgePier, mx + px * 2.2, mz + pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      })
    ) {
      tryPlaceDressingProp(ctx, pBridgePier, mx + px * 2.2, mz + pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      });
    }
    if (
      !tryPlaceDressingProp(ctx, pBridgePier, mx - px * 2.2, mz - pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      })
    ) {
      tryPlaceDressingProp(ctx, pBridgePier, mx - px * 2.2, mz - pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      });
    }
  }

  // 2. Highway Link Dressing (light pylons, gantry signs, barriers along worldGraph 'highway' links only)
  const hwLinks = graph
    ? graph.links.filter((l) => l.cls === 'highway' && l.state === 'intact' && l.path.length >= 2)
    : [];
  const hwShoulderSamples: Array<[number, number, number]> = [];
  const hwOverheadSamples: Array<[number, number, number]> = [];

  if (hwLinks.length > 0) {
    for (let li = 0; li < hwLinks.length; li++) {
      const samples = sampleLinkBendsAndSpacing(hwLinks[li].path, 5.0);
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        if (s.tx < 6 || s.tx >= gridSize - 6 || s.tz < 6 || s.tz >= gridSize - 6) continue;
        if (isInsideSpawnBuildZone(s.tx, s.tz, map.spawns)) continue;
        if (minDistToSpawns(s.tx, s.tz, map.spawns) < 16) continue;
        if (isNearBridgeOrSalvage(map, s.tx, s.tz, 4.0)) continue;
        if (districtTileIndex[s.tz * gridSize + s.tx] >= 0) continue;

        const idx = s.tz * gridSize + s.tx;
        if (biomes[idx] === BIOME.ASPHALT && walkGrid[idx] === 1) {
          hwOverheadSamples.push([s.tx, s.tz, s.yaw]);
        }
        const px = s.fz;
        const pz = -s.fx;
        const side = (s.tx + s.tz + si) % 2 === 0 ? 1 : -1;
        const stx = Math.round(s.tx + px * side * 2.2);
        const stz = Math.round(s.tz + pz * side * 2.2);
        if (stx >= 3 && stx < gridSize - 3 && stz >= 3 && stz < gridSize - 3) {
          hwShoulderSamples.push([stx, stz, s.yaw]);
        }
      }
    }
  } else {
    // Fallback when no worldGraph links are present
    for (let tz = 8; tz < gridSize - 8; tz += 3) {
      for (let tx = 8; tx < gridSize - 8; tx += 3) {
        const idx = tz * gridSize + tx;
        if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
        if (isInsideSpawnBuildZone(tx, tz, map.spawns)) continue;
        if (minDistToSpawns(tx, tz, map.spawns) < 16) continue;
        if (isNearBridgeOrSalvage(map, tx, tz, 4.0)) continue;
        const road = computeRoadDir(biomes, gridSize, tx, tz);
        const yaw = road.yaw;
        if (districtTileIndex[idx] < 0) hwOverheadSamples.push([tx, tz, yaw]);
        const px = road.fz;
        const pz = -road.fx;
        const side = (tx + tz) % 2 === 0 ? 1 : -1;
        const stx = Math.round(tx + px * side * 2.0);
        const stz = Math.round(tz + pz * side * 2.0);
        if (stx >= 3 && stx < gridSize - 3 && stz >= 3 && stz < gridSize - 3) {
          hwShoulderSamples.push([stx, stz, yaw]);
        }
      }
    }
  }

  let lightCount = 0;
  let guardrailCount = 0;
  let soundWallCount = 0;
  let signMastCount = 0;
  let hwBillboardCount = 0;
  let barrierCount = 0;
  let reflectorCount = 0;
  for (let i = 0; i < hwShoulderSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = hwShoulderSamples[i];
    if (districtTileIndex[tz * gridSize + tx] >= 0) continue;
    const roll = rng.next();
    if (hwBillboardCount < 18 && roll < 0.22) {
      const bbType = solarpunk
        ? hwBillboardCount % 3 === 0
          ? 'spCivicMosaicArch'
          : 'spNoticeBoard'
        : hwBillboardCount % 3 === 0
          ? 'neonBillboardStack'
          : 'holoBillboard';
      if (
        tryPlaceDressingProp(ctx, bbType, tx, tz, 'land', 0.98, 1.14, yaw + Math.PI * 0.5, {
          minPeerDist: 13.0,
          stage: 'highway_dressing',
        })
      ) {
        hwBillboardCount++;
      }
    } else if (lightCount < 30 && roll < 0.42) {
      if (
        tryPlaceDressingProp(ctx, pHwLight, tx, tz, 'land', 0.96, 1.1, yaw + Math.PI * 0.5, {
          minPeerDist: 14.0,
          stage: 'highway_dressing',
        })
      ) {
        lightCount++;
      }
    } else if (guardrailCount < 20 && roll < 0.56) {
      if (
        tryPlaceDressingProp(ctx, pHwGuardrail, tx, tz, 'land', 0.95, 1.08, yaw, {
          minPeerDist: 12.0,
          stage: 'highway_dressing',
        })
      ) {
        guardrailCount++;
      }
    } else if (reflectorCount < 12 && roll < 0.66) {
      if (
        tryPlaceDressingProp(ctx, pReflectorRow, tx, tz, 'land', 0.95, 1.05, yaw, {
          minPeerDist: 14.0,
          stage: 'highway_dressing',
        })
      ) {
        reflectorCount++;
      }
    } else if (soundWallCount < 22 && roll < 0.8) {
      if (
        tryPlaceDressingProp(ctx, pHwSoundWall, tx, tz, 'land', 0.96, 1.1, yaw, {
          minPeerDist: 13.0,
          stage: 'highway_dressing',
        })
      ) {
        soundWallCount++;
      }
    } else if (signMastCount < 20 && roll < 0.92) {
      if (
        tryPlaceDressingProp(ctx, pHwSignMast, tx, tz, 'land', 0.98, 1.12, yaw, {
          minPeerDist: 16.0,
          stage: 'highway_dressing',
        })
      ) {
        signMastCount++;
      }
    } else if (barrierCount < 14) {
      if (
        tryPlaceDressingProp(ctx, pHwBarrier, tx, tz, 'land', 0.94, 1.06, yaw, {
          minPeerDist: 16.0,
          stage: 'highway_dressing',
        })
      ) {
        barrierCount++;
      }
    }
  }

  let gantryCount = 0;
  let lanternCount = 0;
  let rampCount = 0;
  for (let i = 0; i < hwOverheadSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = hwOverheadSamples[i];
    if (gantryCount < 16) {
      if (
        tryPlaceDressingProp(ctx, pHwGantry, tx, tz, 'asphalt_overhead', 1.0, 1.12, yaw, {
          minPeerDist: 20.0,
          stage: 'highway_dressing',
        })
      ) {
        gantryCount++;
      }
    } else if (lanternCount < 10 && (lanternCount < 4 || rng.next() < 0.35)) {
      if (
        tryPlaceDressingProp(ctx, pHwLantern, tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
          minPeerDist: 22.0,
          stage: 'highway_dressing',
        })
      ) {
        lanternCount++;
      }
    } else if (rampCount < 4) {
      if (
        tryPlaceDressingProp(ctx, pInterchangeRamp, tx, tz, 'asphalt_overhead', 0.98, 1.04, yaw, {
          minPeerDist: 28.0,
          jitter: 0,
          stage: 'highway_dressing',
        })
      ) {
        rampCount++;
      }
    }
  }

  // 3. District interior street overhead arches (crosswalk & lantern arches inside urbanDistricts)
  let crosswalkCount = 0;
  let distLanternCount = 0;
  for (let di = 0; di < (map.urbanDistricts || []).length && map.props.length < ctx.maxPropCap; di++) {
    const d = map.urbanDistricts[di];
    const x0 = clampInt(d.cx - d.radius, 4, gridSize - 5);
    const x1 = clampInt(d.cx + d.radius, 4, gridSize - 5);
    const z0 = clampInt(d.cz - d.radius, 4, gridSize - 5);
    const z1 = clampInt(d.cz + d.radius, 4, gridSize - 5);
    for (let tz = z0; tz <= z1; tz += 4) {
      for (let tx = x0; tx <= x1; tx += 4) {
        const idx = tz * gridSize + tx;
        if (districtTileIndex[idx] !== di) continue;
        if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
        if (isInsideSpawnBuildZone(tx, tz, map.spawns) || minDistToSpawns(tx, tz, map.spawns) < 14) continue;
        const yaw = computeRoadDir(biomes, gridSize, tx, tz).yaw;
        if (d.kind === 'bio_civic' && distLanternCount < 10) {
          if (
            tryPlaceDressingProp(ctx, pHwLantern, tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
              minPeerDist: 18.0,
              stage: 'highway_dressing',
            })
          ) {
            distLanternCount++;
          }
        } else if (crosswalkCount < 16) {
          const overheadType = crosswalkCount % 2 === 0 ? pHwGantry : pCrosswalk;
          if (
            tryPlaceDressingProp(ctx, overheadType, tx, tz, 'asphalt_overhead', 0.98, 1.08, yaw, {
              minPeerDist: 16.0,
              stage: 'highway_dressing',
            })
          ) {
            crosswalkCount++;
          }
        }
      }
    }
  }

  // 4. Arterial links: lamps & signs at junctions ONLY (#52)
  if (graph) {
    const artJunctions = findArterialJunctions(graph, map.urbanDistricts || [], 12);
    for (let ji = 0; ji < artJunctions.length && map.props.length < ctx.maxPropCap; ji++) {
      const j = artJunctions[ji];
      if (j.tx < 5 || j.tx >= gridSize - 5 || j.tz < 5 || j.tz >= gridSize - 5) continue;
      if (isInsideSpawnBuildZone(j.tx, j.tz, map.spawns) || minDistToSpawns(j.tx, j.tz, map.spawns) < 15) continue;
      const [jfx, jfz] = yawToDir(j.yaw);
      const px = jfz;
      const pz = -jfx;

      let placedLamp = false;
      for (const side of [1, -1]) {
        for (const lat of [2, 3]) {
          const lx = clampInt(Math.round(j.tx + px * side * lat), 3, gridSize - 4);
          const lz = clampInt(Math.round(j.tz + pz * side * lat), 3, gridSize - 4);
          if (
            tryPlaceDressingProp(ctx, pStreetLamp, lx, lz, 'land', 0.94, 1.08, j.yaw, {
              minSpawnDist: 14.0,
              minPeerDist: 8.0,
              stage: 'network_dressing',
            })
          ) {
            placedLamp = true;
            break;
          }
        }
        if (placedLamp) break;
      }

      const signType = solarpunk
        ? ji % 2 === 0
          ? pHwSignMast
          : pAltSign
        : ji % 3 === 0
          ? 'holoBillboard'
          : ji % 3 === 1
            ? pHwSignMast
            : pAltSign;
      let placedSign = false;
      for (const side of [-1, 1]) {
        for (const lat of [2, 3]) {
          const sx = clampInt(Math.round(j.tx + px * side * lat), 3, gridSize - 4);
          const sz = clampInt(Math.round(j.tz + pz * side * lat), 3, gridSize - 4);
          if (
            tryPlaceDressingProp(ctx, signType, sx, sz, 'land', 0.95, 1.08, j.yaw, {
              minSpawnDist: 14.0,
              minPeerDist: 12.0,
              stage: 'network_dressing',
            })
          ) {
            placedSign = true;
            break;
          }
        }
        if (placedSign) break;
      }
    }

    // 5. Track links: passable/render-safe marker posts (never change walkable or buildable tiles!)
    const trackLinks = graph.links.filter((l) => l.cls === 'track' && l.path.length >= 2);
    if (!Array.isArray(map.trackMarkers)) map.trackMarkers = [];
    for (let li = 0; li < trackLinks.length; li++) {
      const samples = sampleLinkBendsAndSpacing(trackLinks[li].path, 9.0);
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        const px = s.fz;
        const pz = -s.fx;
        const side = si % 2 === 0 ? 1 : -1;
        const mtx = clampInt(Math.round(s.tx + px * side * 1.15), 2, gridSize - 3);
        const mtz = clampInt(Math.round(s.tz + pz * side * 1.15), 2, gridSize - 3);
        const mIdx = mtz * gridSize + mtx;
        if (districtTileIndex[mIdx] >= 0) continue;
        if (isInsideSpawnBuildZone(mtx, mtz, map.spawns)) continue;
        const b = biomes[mIdx];
        if (b !== BIOME.DIRT && b !== BIOME.MARSH) continue;
        const mw = map.tileToWorld(mtx, mtz);
        if (map.trackMarkers.some((m) => (m.tx - mtx) ** 2 + (m.tz - mtz) ** 2 < 25)) continue;
        map.trackMarkers.push({
          x: mw.x,
          y: map.getHeightAtWorld(mw.x, mw.z),
          z: mw.z,
          yaw: s.yaw,
          tx: mtx,
          tz: mtz,
        });
      }
    }

    // 6. Maglev links: elevated catenary & roadside signal masts
    const maglevLinks = graph.links.filter((l) => l.cls === 'maglev' && l.path.length >= 2);
    for (let li = 0; li < maglevLinks.length && map.props.length < ctx.maxPropCap; li++) {
      const samples = sampleLinkBendsAndSpacing(maglevLinks[li].path, 11.0);
      let prevAnchor: { x: number; y: number; z: number } | null = null;
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        const px = s.fz;
        const pz = -s.fx;
        let mast: MapProp | null = null;
        if (
          s.tx >= 4 &&
          s.tx < gridSize - 4 &&
          s.tz >= 4 &&
          s.tz < gridSize - 4 &&
          districtTileIndex[s.tz * gridSize + s.tx] < 0 &&
          !isNearBridgeOrSalvage(map, s.tx, s.tz, 4.5)
        ) {
          for (const side of [1, -1]) {
            for (const lat of [2, 3]) {
              const mx = clampInt(Math.round(s.tx + px * side * lat), 4, gridSize - 5);
              const mz = clampInt(Math.round(s.tz + pz * side * lat), 4, gridSize - 5);
              mast = tryPlaceDressingProp(ctx, pHwSignMast, mx, mz, 'land', 0.94, 1.06, s.yaw, {
                minSpawnDist: 16.0,
                minPeerDist: 16.0,
                stage: 'network_dressing',
              });
              if (mast) break;
            }
            if (mast) break;
          }
        }
        const curAnchor = mast
          ? { x: mast.x, y: mast.y + 3.2 * mast.scale, z: mast.z }
          : (() => {
              const w = map.tileToWorld(s.tx, s.tz);
              return { x: w.x, y: map.getHeightAtWorld(w.x, w.z) + 3.8, z: w.z };
            })();
        if (prevAnchor) {
          const span = sqrtApprox((curAnchor.x - prevAnchor.x) ** 2 + (curAnchor.z - prevAnchor.z) ** 2);
          if (span >= 6 && span <= 44) {
            pushCatenaryLink(map, prevAnchor, curAnchor, 0.45, 'neon');
          }
        }
        prevAnchor = curAnchor;
      }
    }
  }
}
