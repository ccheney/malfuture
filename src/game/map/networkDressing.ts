/**
 * Graph-driven link dressing & bridge-shaped prop placement (#44, #45).
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import { minDistToSpawns, type MapProp } from './constants.js';

const DEFAULT_GRID_SIZE = 192;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
import { isNearMajorRoadStructure } from './networkPlanning.js';
import { findHighwayJunctions, findPipelineCrossings } from './worldGraph.js';
import {
  canPlaceOnSurface,
  ensureVignetteArrays,
  pushAmbientEmitter,
  pushCatenaryLink,
  type VignettePlacementContext,
} from './vignettes.js';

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

const OFFSETS_R3 = buildSpiralOffsets(3);
const OFFSETS_R4 = buildSpiralOffsets(4);

/**
 * Dress the severed-overpass site that the road stage cut (`cutSeveredOverpass`): the ruined span
 * at the centre, plus barriers and a sign on the shoulders where they fit. The centre tiles were
 * kept clear of crystals and of earlier prop stages, so the ruined span always lands.
 */
function placeSeveredOverpassScene(ctx: VignettePlacementContext): { tx: number; tz: number } | null {
  const { map } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const site = map.severedOverpass;
  if (!site || map.worldGraph?.links[site.linkId]?.state !== 'severed') return null;
  const { tx: mx, tz: mz, yaw } = site;
  const overpass = ctx.registerProp('ruinedOverpass', mx, mz, 1.0, 1.14, yaw, 0.04);
  if (!overpass) return null;

  // Barriers and detour cues on the dry shoulders flanking the collapsed span
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const px = Math.cos(yaw);
  const pz = -Math.sin(yaw);

  const tryShoulder = (type: string, tx: number, tz: number, propYaw: number): MapProp | null => {
    const rx = clampInt(Math.round(tx), 3, gridSize - 4);
    const rz = clampInt(Math.round(tz), 3, gridSize - 4);
    if (!canPlaceOnSurface(ctx, type, rx, rz, 'land', { minSpawnDist: 18 })) return null;
    return ctx.registerProp(type, rx, rz, 0.94, 1.08, propYaw, 0.05);
  };

  tryShoulder('checkpointBarricade', mx + px * 2.1 + fx * 1.9, mz + pz * 2.1 + fz * 1.9, yaw);
  tryShoulder('checkpointBarricade', mx - px * 2.1 - fx * 1.9, mz - pz * 2.1 - fz * 1.9, yaw + Math.PI);
  tryShoulder('jerseyBarrierRun', mx - px * 2.0 + fx * 1.6, mz - pz * 2.0 + fz * 1.6, yaw);
  tryShoulder('jerseyBarrierRun', mx + px * 2.0 - fx * 1.6, mz + pz * 2.0 - fz * 1.6, yaw);
  tryShoulder('cantileverSignMast', mx + px * 2.6 + fx * 3.4, mz + pz * 2.6 + fz * 3.4, yaw);

  const { vignettes } = ensureVignetteArrays(map);
  const w = map.tileToWorld(mx, mz);
  vignettes.push({ kind: 'severed_overpass', name: 'Severed Overpass', cx: w.x, cz: w.z, yaw });
  pushAmbientEmitter(map, overpass.x, overpass.z, 'flare', 0.85, '#ff5c28');
  return { tx: mx, tz: mz };
}

/**
 * Place the 3 bridge-shaped props (`ruinedOverpass`, `highwayCloverleaf`, `pipeBridge`)
 * strictly from `worldGraph` links/junctions/crossings (#44).
 */
export function placeGraphBridgeProps(ctx: VignettePlacementContext): void {
  const { map, districtTileIndex } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;

  // 1. ruinedOverpass: <= 1 severed-link scene where an alternate road route stays intact
  const severedSite = placeSeveredOverpassScene(ctx);

  // 2. highwayCloverleaf: ONLY at junctions of two highway links
  const junctions = findHighwayJunctions(graph, { minHubDist: 12, minSpacing: 22 });
  let cloverleafCount = 0;
  for (let ji = 0; ji < junctions.length && cloverleafCount < 3 && map.props.length < ctx.maxPropCap; ji++) {
    const j = junctions[ji];
    if (j.tx < 6 || j.tx >= gridSize - 6 || j.tz < 6 || j.tz >= gridSize - 6) continue;
    if (minDistToSpawns(j.tx, j.tz, map.spawns) < 20) continue;
    if (districtTileIndex[j.tz * gridSize + j.tx] >= 0) continue;
    if (isNearMajorRoadStructure(map, j.tx, j.tz, 8)) continue;
    if (severedSite && Math.hypot(j.tx - severedSite.tx, j.tz - severedSite.tz) < 16) continue;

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

  // 3. pipeBridge: ONLY where a pipeline link crosses a road or water
  const pipeCrossings = findPipelineCrossings(graph, map.biomes, gridSize);
  ctx.pipeCrossings = pipeCrossings;
  for (let pi = 0; pi < pipeCrossings.length && map.props.length < ctx.maxPropCap; pi++) {
    const pc = pipeCrossings[pi];
    const offsets = pc.kind === 'water' ? OFFSETS_R4 : OFFSETS_R3;
    for (let oi = 0; oi < offsets.length; oi++) {
      const [ox, oz] = offsets[oi];
      const candX = pc.tx + ox;
      const candZ = pc.tz + oz;
      if (candX < 3 || candX >= gridSize - 3 || candZ < 3 || candZ >= gridSize - 3) continue;
      const surface = pc.kind === 'water' ? 'bank' : 'land';
      if (
        !canPlaceOnSurface(ctx, 'pipeBridge', candX, candZ, surface, {
          minSpawnDist: 16,
          allowNearBridge: true,
        })
      ) {
        continue;
      }
      if (!ctx.farEnough('pipeBridge', candX, candZ, 8.0)) continue;
      if (ctx.registerProp('pipeBridge', candX, candZ, 0.96, 1.1, pc.yaw, 0.04)) {
        break;
      }
    }
  }
}

interface SampledUtilityNode {
  tx: number;
  tz: number;
  yaw: number;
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
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.5) continue;
    const yaw = Math.atan2(dx, dz);

    let isBend = false;
    if (i > 0) {
      const [px, pz] = path[i - 1];
      const pdx = ax - px;
      const pdz = az - pz;
      const plen = Math.hypot(pdx, pdz);
      if (plen > 0.5) {
        const dot = (pdx * dx + pdz * dz) / (plen * segLen);
        if (dot < 0.94) isBend = true;
      }
    }

    if (isBend || i === 0) {
      out.push({ tx: Math.round(ax), tz: Math.round(az), yaw, isBend });
      sinceLast = 0;
    }

    let d = spacing - sinceLast;
    while (d < segLen - 1.5) {
      const t = d / segLen;
      out.push({
        tx: Math.round(ax + dx * t),
        tz: Math.round(az + dz * t),
        yaw,
        isBend: false,
      });
      d += spacing;
    }
    sinceLast = segLen - (d - spacing);
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  out.push({
    tx: Math.round(last[0]),
    tz: Math.round(last[1]),
    yaw: Math.atan2(last[0] - prev[0], last[1] - prev[1]),
    isBend: false,
  });
  return out;
}

/**
 * Dress worldGraph `power` and `pipeline` links (#45):
 * - `power`: place `utilityPowerPylon` at bends & fixed spacing, plus `CatenaryLink` spans across all links
 * - `pipeline`: place `pipelineSegmentRun` (and occasional `pipelineJunctionValve` at bends), keeping `pipeBridge` crossings clear.
 */
export function placeUtilityLinkDressing(ctx: VignettePlacementContext): void {
  const { map, districtTileIndex } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;

  const placedPylons: MapProp[] = [];
  const findNearestExistingPylon = (wx: number, wz: number, maxDist: number): MapProp | null => {
    let best: MapProp | null = null;
    let bestD = maxDist;
    for (let i = 0; i < placedPylons.length; i++) {
      const d = Math.hypot(placedPylons[i].x - wx, placedPylons[i].z - wz);
      if (d <= bestD) {
        bestD = d;
        best = placedPylons[i];
      }
    }
    return best;
  };

  // 1. Power links: pylons at bends & fixed 10-tile spacing + catenary spans
  const powerLinks = graph.links.filter((l) => l.cls === 'power' && l.path.length >= 2);
  for (let li = 0; li < powerLinks.length && map.props.length < ctx.maxPropCap; li++) {
    const link = powerLinks[li];
    const samples = sampleLinkBendsAndSpacing(link.path, 10);
    let prevPylon: MapProp | null = null;

    for (let si = 0; si < samples.length && map.props.length < ctx.maxPropCap; si++) {
      const s = samples[si];
      const sw = map.tileToWorld(s.tx, s.tz);
      let pylon = findNearestExistingPylon(sw.x, sw.z, 13.0);

      if (!pylon) {
        for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
          const [ox, oz] = OFFSETS_R3[oi];
          const candX = s.tx + ox;
          const candZ = s.tz + oz;
          if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
          if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
          if (!canPlaceOnSurface(ctx, 'utilityPowerPylon', candX, candZ, 'land', { minSpawnDist: 16 })) continue;
          if (!ctx.farEnough('utilityPowerPylon', candX, candZ, 8.0)) continue;
          pylon = ctx.registerProp('utilityPowerPylon', candX, candZ, 0.98, 1.12, s.yaw, 0.04);
          if (pylon) {
            placedPylons.push(pylon);
            break;
          }
        }
      }

      if (pylon) {
        if (prevPylon && prevPylon !== pylon) {
          const span = Math.hypot(pylon.x - prevPylon.x, pylon.z - prevPylon.z);
          if (span >= 6 && span <= 48) {
            pushCatenaryLink(
              map,
              { x: prevPylon.x, y: prevPylon.y + 4.1 * prevPylon.scale, z: prevPylon.z },
              { x: pylon.x, y: pylon.y + 4.1 * pylon.scale, z: pylon.z },
              clampInt(Math.round(span * 8) / 100, 0.65, 1.9),
              'power'
            );
          }
        }
        prevPylon = pylon;
      }
    }
  }

  // 2. Pipeline links: pipe segments along routes (respecting pipeBridge crossings)
  const pipeCrossings = ctx.pipeCrossings ?? findPipelineCrossings(graph, map.biomes, gridSize);
  const nearPipeCrossing = (tx: number, tz: number): boolean => {
    for (let i = 0; i < pipeCrossings.length; i++) {
      const dx = tx - pipeCrossings[i].tx;
      const dz = tz - pipeCrossings[i].tz;
      if (dx * dx + dz * dz < 12.25) return true;
    }
    return false;
  };

  const pipeLinks = graph.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
  for (let li = 0; li < pipeLinks.length && map.props.length < ctx.maxPropCap; li++) {
    const link = pipeLinks[li];
    const samples = sampleLinkBendsAndSpacing(link.path, 7.5);
    for (let si = 0; si < samples.length && map.props.length < ctx.maxPropCap; si++) {
      const s = samples[si];
      if (nearPipeCrossing(s.tx, s.tz)) continue;
      // pipelineSegmentRun geometry runs along local X -> rotate by +PI/2 so it aligns with link tangent
      const pipeYaw = s.isBend ? s.yaw : s.yaw + Math.PI * 0.5;
      const tryType =
        s.isBend && si % 2 === 1 && ctx.farEnough('pipelineJunctionValve', s.tx, s.tz, 16)
          ? 'pipelineJunctionValve'
          : 'pipelineSegmentRun';

      for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
        const [ox, oz] = OFFSETS_R3[oi];
        const candX = s.tx + ox;
        const candZ = s.tz + oz;
        if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
        if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
        if (nearPipeCrossing(candX, candZ)) continue;
        if (!canPlaceOnSurface(ctx, tryType, candX, candZ, 'land', { minSpawnDist: 17 })) continue;
        if (!ctx.farEnough(tryType, candX, candZ, tryType === 'pipelineJunctionValve' ? 16 : 6.0)) continue;
        if (ctx.registerProp(tryType, candX, candZ, 0.96, 1.08, pipeYaw, 0.04)) {
          break;
        }
      }
    }
  }
}
