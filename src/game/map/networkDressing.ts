/**
 * Graph-driven link dressing & bridge-shaped prop placement (#44, #45).
 * Strictly independent of src/engine, src/ui, and src/ai.
 *
 * Pylons, pipe pieces and pipe bridges are not searched for here: the graph stage chose their sites
 * (`planUtilityDressing`) and dropped the links it could not dress, so this module only places them.
 */

import {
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
import { isNearMajorRoadStructure } from './networkPlanning.js';
import { findHighwayJunctions } from './worldGraph.js';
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
 * Place the road bridge-shaped props (`ruinedOverpass`, `highwayCloverleaf`) strictly from
 * `worldGraph` links and junctions (#44). `pipeBridge` comes from the utility plan
 * (`placePlannedUtilityProps`).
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
  for (let r = 0; r < plan.powerRuns.length; r++) {
    const run = plan.powerRuns[r];
    for (let k = 1; k < run.length; k++) {
      const a = placed[run[k - 1]];
      const b = placed[run[k]];
      if (!a || !b || a === b) continue;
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
