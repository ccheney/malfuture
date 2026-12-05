/**
 * Graph-stage network decisions that change terrain or the worldGraph (#44, #45).
 *
 * Everything here runs in the road stage of `generateMap`, before crystals and before any prop
 * stage, and runs for preview maps too, so a preview and a match map built from the same seed get
 * the same terrain and the same worldGraph. The prop stages only place props at the sites chosen
 * here. Terrain-only rules: no props, no randomness, no clock.
 */

import { BIOME, isInsideSpawnBuildZone, minDistToSpawns, type GameMapLike } from './constants.js';
import { addPlace, findSeverableRoadLinks } from './worldGraph.js';

const DEFAULT_GRID_SIZE = 192;

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const OCTO_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Tiles of each district footprint (`radius` circle), -1 outside every district. */
export function buildDistrictTileIndex(map: GameMapLike): Int16Array {
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const index = new Int16Array(gridSize * gridSize).fill(-1);
  const districts = map.urbanDistricts || [];
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const r2 = d.radius * d.radius;
    const x0 = Math.max(2, d.cx - d.radius);
    const x1 = Math.min(gridSize - 3, d.cx + d.radius);
    const z0 = Math.max(2, d.cz - d.radius);
    const z1 = Math.min(gridSize - 3, d.cz + d.radius);
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 <= r2) index[tz * gridSize + tx] = di;
      }
    }
  }
  return index;
}

export function computePolylineMidpoint(path: ReadonlyArray<readonly [number, number]>): {
  tx: number;
  tz: number;
  yaw: number;
} {
  if (path.length === 0) return { tx: 0, tz: 0, yaw: 0 };
  if (path.length === 1) return { tx: Math.round(path[0][0]), tz: Math.round(path[0][1]), yaw: 0 };

  let totalLen = 0;
  for (let i = 0; i < path.length - 1; i++) {
    totalLen += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  }
  const target = totalLen * 0.5;
  let accum = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (accum + segLen >= target && segLen > 1e-4) {
      const f = (target - accum) / segLen;
      return {
        tx: Math.round(ax + (bx - ax) * f),
        tz: Math.round(az + (bz - az) * f),
        yaw: Math.atan2(bx - ax, bz - az),
      };
    }
    accum += segLen;
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  return {
    tx: Math.round(last[0]),
    tz: Math.round(last[1]),
    yaw: Math.atan2(last[0] - prev[0], last[1] - prev[1]),
  };
}

export function isNearMajorRoadStructure(map: GameMapLike, tx: number, tz: number, minDist = 10): boolean {
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (Math.hypot(tx - br.tx, tz - br.tz) < minDist) return true;
    if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) < minDist) return true;
    if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) < minDist) return true;
  }
  const viaducts = map.viaducts || [];
  for (let i = 0; i < viaducts.length; i++) {
    const v = viaducts[i];
    if (Math.hypot(tx - v.tx, tz - v.tz) < minDist) return true;
  }
  const tunnels = map.tunnels || [];
  for (let i = 0; i < tunnels.length; i++) {
    const t = tunnels[i];
    if (
      Math.hypot(tx - t.cx, tz - t.cz) < minDist ||
      Math.hypot(tx - t.ax, tz - t.az) < minDist ||
      Math.hypot(tx - t.bx, tz - t.bz) < minDist
    ) {
      return true;
    }
  }
  const portals = map.edgePortals || [];
  for (let i = 0; i < portals.length; i++) {
    if (Math.hypot(tx - portals[i].tx, tz - portals[i].tz) < minDist) return true;
  }
  const salvages = map.salvageNodes || [];
  for (let i = 0; i < salvages.length; i++) {
    if (Math.hypot(tx - salvages[i].tx, tz - salvages[i].tz) < minDist) return true;
  }
  return false;
}

function verifyRoadNetworkAndLoopIntact(map: GameMapLike, excludedIndices: ReadonlySet<number>): boolean {
  const size = map.size || DEFAULT_GRID_SIZE;
  const N = size * size;
  const { biomes, spawns } = map;
  const districts = map.urbanDistricts || [];

  const isAsphalt = (idx: number): boolean => biomes[idx] === BIOME.ASPHALT && !excludedIndices.has(idx);

  // 1. Verify single connected asphalt component touching all spawns & districts
  const compId = new Int32Array(N).fill(-1);
  const compSizes: number[] = [];
  const queue = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (!isAsphalt(i) || compId[i] >= 0) continue;
    const cid = compSizes.length;
    if (cid >= 1) {
      // Any second asphalt fragment created by severing disqualifies this cut
      return false;
    }
    let head = 0;
    let tail = 0;
    compId[i] = cid;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = cx + OCTO_8[d][0];
        const nz = cz + OCTO_8[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (compId[nIdx] >= 0 || !isAsphalt(nIdx)) continue;
        compId[nIdx] = cid;
        queue[tail++] = nIdx;
      }
    }
    compSizes.push(tail);
  }
  if (compSizes.length !== 1) return false;

  const touchesRoadNear = (cx: number, cz: number, r: number): boolean => {
    const r2 = r * r;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(size - 1, Math.ceil(cz + r)); z++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2 && compId[z * size + x] === 0) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < spawns.length; i++) {
    if (!touchesRoadNear(spawns[i].tx, spawns[i].tz, 13)) return false;
  }
  for (let i = 0; i < districts.length; i++) {
    if (!touchesRoadNear(districts[i].cx, districts[i].cz, districts[i].radius + 2)) return false;
  }

  // 2. If >= 3 settlements exist, verify coarse 8x8 settlement loop still holds
  if (spawns.length + districts.length >= 3) {
    const cellSize = 8;
    const gw = Math.ceil(size / cellSize);
    const gN = gw * gw;
    const coarse = new Uint8Array(gN);
    for (let tz = 0; tz < size; tz++) {
      const gz = Math.floor(tz / cellSize);
      const row = tz * size;
      for (let tx = 0; tx < size; tx++) {
        if (isAsphalt(row + tx)) coarse[gz * gw + Math.floor(tx / cellSize)] = 1;
      }
    }
    const edges: Array<[number, number]> = [];
    for (let gz = 0; gz < gw; gz++) {
      for (let gx = 0; gx < gw; gx++) {
        const u = gz * gw + gx;
        if (!coarse[u]) continue;
        if (gx + 1 < gw && coarse[u + 1]) edges.push([u, u + 1]);
        if (gz + 1 < gw && coarse[u + gw]) edges.push([u, u + gw]);
      }
    }
    const dist = new Int16Array(gN);
    const q2 = new Int32Array(gN);
    let hasLoop = false;
    for (let e = 0; e < edges.length && !hasLoop; e++) {
      const [u, v] = edges[e];
      dist.fill(-1);
      dist[u] = 0;
      let head = 0;
      let tail = 0;
      q2[tail++] = u;
      while (head < tail) {
        const cur = q2[head++];
        if (cur === v) break;
        const dCur = dist[cur];
        const cx = cur % gw;
        const cz = (cur - cx) / gw;
        for (let d = 0; d < 4; d++) {
          const nx = cx + CARDINAL_4[d][0];
          const nz = cz + CARDINAL_4[d][1];
          if (nx < 0 || nx >= gw || nz < 0 || nz >= gw) continue;
          const nIdx = nz * gw + nx;
          if (!coarse[nIdx]) continue;
          if ((cur === u && nIdx === v) || (cur === v && nIdx === u)) continue;
          if (dist[nIdx] >= 0) continue;
          dist[nIdx] = dCur + 1;
          q2[tail++] = nIdx;
        }
      }
      if (dist[v] >= 5) hasLoop = true;
    }
    if (!hasLoop) return false;
  }

  return true;
}

/** Radius (tiles) around the severed-overpass centre that later stages keep clear for its props. */
export const SEVERED_SITE_RESERVE = 2;

/**
 * Choose at most one severable road link (an intact highway or arterial with an alternate road
 * route) and cut a short gap in its asphalt at the path midpoint (#44). The link becomes
 * `'severed'`, a `'scene'` place marks the gap, and `map.severedOverpass` records the site for the
 * prop stage. Tiles within `SEVERED_SITE_RESERVE` of the centre go into `usedTiles`, so crystals
 * keep off the site.
 *
 * Only `biomes` and `buildGrid` change: `walkGrid` stays walkable, so units still drive across the
 * gap. The detour is visual until #50 makes the cut a pathing obstacle.
 */
export function cutSeveredOverpass(map: GameMapLike, usedTiles: Set<number>): void {
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;
  const districtTileIndex = buildDistrictTileIndex(map);
  const seepNodes = map.seepNodes || [];
  const candidates = findSeverableRoadLinks(graph);

  for (let i = 0; i < candidates.length; i++) {
    const link = candidates[i];
    const { tx: mx, tz: mz, yaw } = computePolylineMidpoint(link.path);
    if (mx < 8 || mx >= gridSize - 9 || mz < 8 || mz >= gridSize - 9) continue;
    const midIdx = mz * gridSize + mx;
    if (isInsideSpawnBuildZone(mx, mz, map.spawns)) continue;
    if (minDistToSpawns(mx, mz, map.spawns) < 24) continue;
    if (districtTileIndex[midIdx] >= 0) continue;
    if (isNearMajorRoadStructure(map, mx, mz, 10)) continue;
    if (usedTiles.has(midIdx)) continue;
    let nearSeep = false;
    for (let s = 0; s < seepNodes.length; s++) {
      if ((seepNodes[s].tx - mx) ** 2 + (seepNodes[s].tz - mz) ** 2 <= 36) {
        nearSeep = true;
        break;
      }
    }
    if (nearSeep) continue;

    // The midpoint must sit on road, clear of water, cliff, ramp, ford and concrete.
    let nearAsphalt = false;
    let nearBadBiome = false;
    for (let dz = -2; dz <= 2 && !nearBadBiome; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const b = map.biomes[(mz + dz) * gridSize + (mx + dx)];
        if (b === BIOME.ASPHALT) nearAsphalt = true;
        if (
          b === BIOME.WATER ||
          b === BIOME.SEEP ||
          b === BIOME.CLIFF ||
          b === BIOME.RAMP ||
          b === BIOME.FORD ||
          b === BIOME.CONCRETE
        ) {
          nearBadBiome = true;
          break;
        }
      }
    }
    if (!nearAsphalt || nearBadBiome) continue;

    // Asphalt tiles in a small collapse gap (r <= 1.65) around the centre.
    const cutTiles = new Set<number>();
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz > 2.75) continue;
        const ntx = mx + dx;
        const ntz = mz + dz;
        if (ntx < 3 || ntx >= gridSize - 3 || ntz < 3 || ntz >= gridSize - 3) continue;
        const nIdx = ntz * gridSize + ntx;
        if (map.biomes[nIdx] === BIOME.ASPHALT && map.walkGrid[nIdx] === 1) cutTiles.add(nIdx);
      }
    }
    if (cutTiles.size > 0 && !verifyRoadNetworkAndLoopIntact(map, cutTiles)) continue;

    link.state = 'severed';
    for (const cIdx of cutTiles) {
      map.biomes[cIdx] = BIOME.DIRT;
      map.buildGrid[cIdx] = 0;
    }
    addPlace(graph, 'scene', mx, mz, 'Severed Overpass');
    map.severedOverpass = { tx: mx, tz: mz, yaw, linkId: link.id };
    for (let dz = -SEVERED_SITE_RESERVE; dz <= SEVERED_SITE_RESERVE; dz++) {
      for (let dx = -SEVERED_SITE_RESERVE; dx <= SEVERED_SITE_RESERVE; dx++) {
        usedTiles.add((mz + dz) * gridSize + (mx + dx));
      }
    }
    return;
  }
}
