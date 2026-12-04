/**
 * Wide objective scattering and anchor placement for Relics, Tech Landmarks, Sacred Sites,
 * Vaults, Waystations, Garrisons, Collapsible Chokes, Caches, and Wave 2 Hazards.
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp, SeededRNG } from '../../engine/math.js';
import { buildFilletedMaglevPath, distanceToBridgeObb, getBridgeObbList, type BridgeObb } from '../worldMechanics.js';
import {
  BIOME,
  LEGACY_GEN_SIZE,
  WAVE2_HAZARD_CONFIG,
  minDistToSpawns,
  isInsideSpawnBuildZone,
  type ExpansionHints,
  type ExplicitCoordEntry,
  type GameMapLike,
  type WorldTilePoint,
  type MapFeatureAnchor,
  type MapTechLandmarkAnchor,
  type MapWaystationAnchor,
  type MapGarrisonAnchor,
  type MapChokeAnchor,
  type MapHazardAnchor,
  type TilePoint,
} from './constants.js';
import { buildMapBridges, buildMapViaducts } from './roadsAndUrban.js';
import {
  rebalanceContestedSalvageNodes,
  scatterSectorPoints,
  type ScatterAvoidPoint,
} from './resourcesAndObjectives.js';
import { stampSalvagePad } from './terrainSculpting.js';
import { canPlaceOnSurface, pushAmbientEmitter, type VignettePlacementContext } from './networkDressing.js';
import { computeSpawnWalkableDistanceFields, FIELD_DIST_UNREACHABLE } from './fields.js';
import {
  attachBridgeIdsToCrossings,
  findRoadLinksAtTile,
  hasAlternateRoadRoute,
  registerMaglevLinks,
} from './worldGraph.js';

interface PlaceAnchorOptions {
  minSpawnDist?: number;
  minPeerDist?: number;
  minSalvageDist?: number;
  reserveRadius?: number;
  maxSearch?: number;
  allowOnBridge?: boolean;
  requireAsphalt?: boolean;
  avoidAsphalt?: boolean;
  avoidMarsh?: boolean;
  allowOnFord?: boolean;
  allowOnRamp?: boolean;
  minHeight?: number;
  requireFlat?: boolean;
  requireClear5x5?: boolean;
  avoidDistricts?: boolean;
}

interface MaglevRouteWaypoint {
  tx: number;
  tz: number;
  x: number;
  z: number;
}

function avoidMaglevBridgeIntersections(
  route: MaglevRouteWaypoint[],
  bridges: ReturnType<typeof buildMapBridges>,
  map: GameMapLike
): void {
  const obbs = getBridgeObbList(bridges);
  if (route.length < 2 || obbs.length === 0) return;

  const padLong = 4.2;
  const padLat = 4.8;
  const mapMid = WORLD_SIZE * 0.5;
  const clampTile = (v: number): number => clamp(Math.round(v), 6, MAP_SIZE - 7);

  const nudgePointOutside = (wx: number, wz: number, obb: BridgeObb): { x: number; z: number } => {
    const vx = wx - obb.cx;
    const vz = wz - obb.cz;
    const along = vx * obb.dx + vz * obb.dz;
    const lat = vx * obb.px + vz * obb.pz;
    const signAlong = along >= 0 ? 1 : -1;
    const signLat =
      Math.abs(lat) > 0.25 ? (lat > 0 ? 1 : -1) : (obb.cx - mapMid) * obb.px + (obb.cz - mapMid) * obb.pz >= 0 ? 1 : -1;
    const needLong = obb.halfLen + padLong + 1.5 - Math.abs(along);
    const needLat = obb.halfWid + padLat + 1.5 - Math.abs(lat);
    if (needLong <= 0 || needLat <= 0) return { x: wx, z: wz };

    if (needLong < needLat) {
      return {
        x: wx + obb.dx * signAlong * needLong,
        z: wz + obb.dz * signAlong * needLong,
      };
    }
    return {
      x: wx + obb.px * signLat * needLat,
      z: wz + obb.pz * signLat * needLat,
    };
  };

  for (let pass = 0; pass < 10; pass++) {
    let adjusted = false;

    // 1. Push any waypoint inside or too close to a bridge OBB cleanly outside
    for (let i = 0; i < route.length; i++) {
      const wp = route[i];
      for (let b = 0; b < obbs.length; b++) {
        if (distanceToBridgeObb(wp.x, wp.z, obbs[b], padLong, padLat) <= 0.05) {
          const moved = nudgePointOutside(wp.x, wp.z, obbs[b]);
          wp.tx = clampTile(moved.x / TILE_SIZE - 0.5);
          wp.tz = clampTile(moved.z / TILE_SIZE - 0.5);
          const worldPt = map.tileToWorld(wp.tx, wp.tz);
          wp.x = worldPt.x;
          wp.z = worldPt.z;
          adjusted = true;
        }
      }
    }

    // 2. Check straight chords AND filleted spline points for bridge intersections
    for (let i = 0; i < route.length; i++) {
      const a = route[i];
      const b = route[(i + 1) % route.length];
      let hitObb: BridgeObb | null = null;
      let hitX = 0;
      let hitZ = 0;
      for (let s = 1; s <= 7 && !hitObb; s++) {
        const t = s / 8;
        const sx = a.x + (b.x - a.x) * t;
        const sz = a.z + (b.z - a.z) * t;
        for (let bi = 0; bi < obbs.length; bi++) {
          if (distanceToBridgeObb(sx, sz, obbs[bi], padLong, padLat) <= 0.05) {
            hitObb = obbs[bi];
            hitX = sx;
            hitZ = sz;
            break;
          }
        }
      }
      if (!hitObb) continue;

      const moved = nudgePointOutside(hitX, hitZ, hitObb);
      const bx = clampTile(moved.x / TILE_SIZE - 0.5);
      const bz = clampTile(moved.z / TILE_SIZE - 0.5);
      const worldBend = map.tileToWorld(bx, bz);
      if (
        route.length < 18 &&
        Math.hypot(worldBend.x - a.x, worldBend.z - a.z) > 6 &&
        Math.hypot(worldBend.x - b.x, worldBend.z - b.z) > 6
      ) {
        route.splice(i + 1, 0, { tx: bx, tz: bz, x: worldBend.x, z: worldBend.z });
      } else {
        const pushDx = moved.x - hitX;
        const pushDz = moved.z - hitZ;
        for (const end of [a, b]) {
          end.tx = clampTile((end.x + pushDx) / TILE_SIZE - 0.5);
          end.tz = clampTile((end.z + pushDz) / TILE_SIZE - 0.5);
          const w = map.tileToWorld(end.tx, end.tz);
          end.x = w.x;
          end.z = w.z;
        }
      }
      adjusted = true;
      break;
    }

    if (!adjusted) {
      // Final check along actual filleted path
      const spline = buildFilletedMaglevPath(route, 8.0, 8);
      let splineHit = false;
      for (let si = 0; si < spline.points.length && !splineHit; si++) {
        const sp = spline.points[si];
        for (let bi = 0; bi < obbs.length; bi++) {
          if (distanceToBridgeObb(sp.x, sp.z, obbs[bi], padLong * 0.75, padLat * 0.75) <= 0.05) {
            const moved = nudgePointOutside(sp.x, sp.z, obbs[bi]);
            let bestIdx = 0;
            let bestD2 = Infinity;
            for (let wi = 0; wi < route.length; wi++) {
              const d2 = (route[wi].x - sp.x) ** 2 + (route[wi].z - sp.z) ** 2;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestIdx = wi;
              }
            }
            const targetWp = route[bestIdx];
            targetWp.tx = clampTile((targetWp.x + (moved.x - sp.x)) / TILE_SIZE - 0.5);
            targetWp.tz = clampTile((targetWp.z + (moved.z - sp.z)) / TILE_SIZE - 0.5);
            const nw = map.tileToWorld(targetWp.tx, targetWp.tz);
            targetWp.x = nw.x;
            targetWp.z = nw.z;
            splineHit = true;
            adjusted = true;
            break;
          }
        }
      }
    }

    if (!adjusted) break;
  }
}

export function attachExpansionFeatures(
  map: GameMapLike,
  _rng: SeededRNG,
  usedCrystalSet: Set<number>,
  extraHints: ExpansionHints = {}
): void {
  const { biomes, heights, walkGrid, spawns, salvageNodes, seepNodes } = map;
  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const sc = (v: number): number => Math.round(v * scale);
  const scPairs = <T extends Array<number | string>>(
    arr: ReadonlyArray<[number, number, ...T]>
  ): Array<[number, number, ...T]> => arr.map(([x, z, ...rest]) => [sc(x), sc(z), ...rest]);

  const bridges = buildMapBridges(map, usedCrystalSet, extraHints);
  const bridgeTileSet = new Set<number>();
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    for (let j = 0; j < br.tiles.length; j++) {
      bridgeTileSet.add(br.tiles[j].tz * MAP_SIZE + br.tiles[j].tx);
    }
  }

  const placedPoints: Array<{ tx: number; tz: number; r: number }> = [];
  for (let i = 0; i < bridges.length; i++) {
    placedPoints.push({ tx: bridges[i].kioskTx, tz: bridges[i].kioskTz, r: 2.5 });
  }

  const pCount = spawns.length;
  let spawnPathDists = computeSpawnWalkableDistanceFields(spawns, MAP_SIZE, biomes, heights, walkGrid);
  if (pCount >= 2 && salvageNodes.length > 0 && typeof map.worldGraph === 'object') {
    const needsPostBridgeRelayRebalance = salvageNodes.some((sn) => {
      const idx = sn.tz * MAP_SIZE + sn.tx;
      let d0 = FIELD_DIST_UNREACHABLE;
      let d1 = FIELD_DIST_UNREACHABLE;
      for (let s = 0; s < pCount; s++) {
        const d = spawnPathDists[s][idx];
        if (d < 18 || d >= FIELD_DIST_UNREACHABLE) return true;
        if (d < d0) {
          d1 = d0;
          d0 = d;
        } else if (d < d1) {
          d1 = d;
        }
      }
      return (d1 - d0) / Math.max(1, (d0 + d1) * 0.5) > 0.135;
    });
    if (needsPostBridgeRelayRebalance) {
      rebalanceContestedSalvageNodes({
        salvageNodes,
        spawns,
        biomes,
        heights,
        walkGrid,
        seepNodes,
        urbanDistricts: map.urbanDistricts,
        worldGraph: map.worldGraph,
        autoBridges: extraHints.autoBridges,
      });
      for (let i = 0; i < salvageNodes.length; i++) {
        stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, map.buildGrid);
      }
      spawnPathDists = computeSpawnWalkableDistanceFields(spawns, MAP_SIZE, biomes, heights, walkGrid);
    }
  }

  const isFlat3x3 = (tx: number, tz: number, maxDiff = 0.55): boolean => {
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 1 || nx >= MAP_SIZE - 1 || nz < 1 || nz >= MAP_SIZE - 1) return false;
        const nIdx = nz * MAP_SIZE + nx;
        if (walkGrid[nIdx] !== 1) return false;
        const h = heights[nIdx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    return maxH - minH <= maxDiff;
  };

  const isClear5x5 = (tx: number, tz: number): boolean => {
    const centerH = heights[tz * MAP_SIZE + tx];
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz > 5) continue;
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 2 || nx >= MAP_SIZE - 2 || nz < 2 || nz >= MAP_SIZE - 2) return false;
        const nIdx = nz * MAP_SIZE + nx;
        if (walkGrid[nIdx] !== 1) return false;
        const nb = biomes[nIdx];
        if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.CLIFF) return false;
        if (Math.abs(heights[nIdx] - centerH) > 0.85) return false;
      }
    }
    return true;
  };

  const canUseTile = (tx: number, tz: number, opts: PlaceAnchorOptions = {}): boolean => {
    if (tx < 5 || tx > MAP_SIZE - 6 || tz < 5 || tz > MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1) return false;
    for (let s = 0; s < pCount; s++) {
      if (spawnPathDists[s][idx] >= FIELD_DIST_UNREACHABLE) return false;
    }
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    const minSpawnDist = opts.minSpawnDist ?? 18.5;
    if (minDistToSpawns(tx, tz, spawns) < minSpawnDist) return false;
    if (usedCrystalSet && usedCrystalSet.has(idx)) return false;
    if (!opts.allowOnBridge && bridgeTileSet.has(idx)) return false;

    const minSalvageDist = opts.minSalvageDist ?? 4.5;
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) < minSalvageDist) return false;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) < 3.6) return false;
    }
    if (opts.requireAsphalt && biomes[idx] !== BIOME.ASPHALT) return false;
    if (opts.avoidAsphalt && biomes[idx] === BIOME.ASPHALT) return false;
    if (opts.avoidMarsh && biomes[idx] === BIOME.MARSH) return false;
    if (biomes[idx] === BIOME.WATER || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.CLIFF) return false;
    if (!opts.allowOnFord && biomes[idx] === BIOME.FORD) return false;
    if (!opts.allowOnRamp && biomes[idx] === BIOME.RAMP) return false;
    if (opts.minHeight !== undefined && heights[idx] < opts.minHeight) return false;
    if (opts.requireFlat && !isFlat3x3(tx, tz)) return false;
    if (opts.requireClear5x5 && !isClear5x5(tx, tz)) return false;
    if (opts.avoidDistricts && Array.isArray(map.urbanDistricts)) {
      for (let i = 0; i < map.urbanDistricts.length; i++) {
        const d = map.urbanDistricts[i];
        if (Math.hypot(tx - d.cx, tz - d.cz) <= d.radius + 1.5) return false;
      }
    }

    const minPeerDist = opts.minPeerDist ?? 5.5;
    for (let i = 0; i < placedPoints.length; i++) {
      const p = placedPoints[i];
      const dReq =
        opts.minPeerDist !== undefined ? Math.min(minPeerDist, p.r || minPeerDist) : Math.max(minPeerDist, p.r || 0);
      if (Math.hypot(tx - p.tx, tz - p.tz) < dReq) return false;
    }
    return true;
  };

  const placeAnchor = (targetTx: number, targetTz: number, opts: PlaceAnchorOptions = {}): WorldTilePoint | null => {
    const cx = clamp(Math.round(targetTx), 6, MAP_SIZE - 7);
    const cz = clamp(Math.round(targetTz), 6, MAP_SIZE - 7);
    const maxR = opts.maxSearch ?? sc(24);
    const minSpawnReq = Math.max(18.0, opts.minSpawnDist ?? 18.5);
    const passes: PlaceAnchorOptions[] = [
      { ...opts, minSpawnDist: minSpawnReq },
      {
        ...opts,
        minSpawnDist: minSpawnReq,
        avoidAsphalt: false,
        avoidMarsh: false,
        avoidDistricts: false,
        requireFlat: false,
        minHeight: undefined,
      },
      { minSpawnDist: minSpawnReq, minPeerDist: 3.0, allowOnBridge: opts.allowOnBridge },
    ];
    for (let pIdx = 0; pIdx < passes.length; pIdx++) {
      const passOpts = passes[pIdx];
      for (let r = 0; r <= maxR; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const tx = cx + dx;
            const tz = cz + dz;
            if (!canUseTile(tx, tz, passOpts)) continue;
            placedPoints.push({ tx, tz, r: opts.reserveRadius ?? 3.5 });
            const w = map.tileToWorld(tx, tz);
            return { tx, tz, x: w.x, z: w.z };
          }
        }
      }
    }
    return null;
  };

  const cx = Math.round(MAP_SIZE * 0.5);
  const cz = Math.round(MAP_SIZE * 0.5);
  const featRng = new SeededRNG((map.seed ^ 0x9e3779b9) >>> 0);
  const rareUsedRef = { used: false };
  const avoidList: ScatterAvoidPoint[] = [
    ...salvageNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.5 })),
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 6.5 })),
  ];

  const getSpawnPathInfo = (tx: number, tz: number) => {
    const idx = tz * MAP_SIZE + tx;
    let d0 = FIELD_DIST_UNREACHABLE;
    let d1 = FIELD_DIST_UNREACHABLE;
    let nearestSpawn = 0;
    let minWalk = FIELD_DIST_UNREACHABLE;
    for (let s = 0; s < pCount; s++) {
      const d = spawnPathDists[s][idx];
      if (d < minWalk) minWalk = d;
      if (d < d0) {
        d1 = d0;
        d0 = d;
        nearestSpawn = s;
      } else if (d < d1) {
        d1 = d;
      }
    }
    const contestedDiff =
      pCount < 2
        ? 0
        : d0 < FIELD_DIST_UNREACHABLE && d1 < FIELD_DIST_UNREACHABLE
          ? (d1 - d0) / Math.max(1, (d0 + d1) * 0.5)
          : 1;
    return { d0, d1, nearestSpawn, minWalk, contestedDiff };
  };

  const commitPlacedPoint = (tx: number, tz: number, reserveRadius: number, avoidRadius: number): WorldTilePoint => {
    placedPoints.push({ tx, tz, r: reserveRadius });
    avoidList.push({ tx, tz, r: avoidRadius });
    const w = map.tileToWorld(tx, tz);
    return { tx, tz, x: w.x, z: w.z };
  };

  const placeContestedPoints = (
    count: number,
    opts: {
      minSpawnDist?: number;
      minPeerDist?: number;
      reserveRadius?: number;
      avoidRadius?: number;
      maxDiff?: number;
    }
  ): WorldTilePoint[] => {
    const minSpawnDist = opts.minSpawnDist ?? 18.5;
    const minPeerDist = opts.minPeerDist ?? 24;
    const reserveRadius = opts.reserveRadius ?? 4.5;
    const avoidRadius = opts.avoidRadius ?? 8.5;
    const maxDiff = opts.maxDiff ?? 0.12;

    interface Cand {
      tx: number;
      tz: number;
      idx: number;
      contestedDiff: number;
    }

    const collectCands = (
      strict: boolean,
      diffCap: number,
      stride: number,
      avoidDistricts: boolean,
      tightPack: boolean
    ): Cand[] => {
      const out: Cand[] = [];
      for (let tz = 8; tz < MAP_SIZE - 8; tz += stride) {
        for (let tx = 8; tx < MAP_SIZE - 8; tx += stride) {
          if (
            !canUseTile(tx, tz, {
              minSpawnDist,
              minPeerDist: tightPack ? 3.2 : 6.5,
              minSalvageDist: tightPack ? 3.2 : 4.5,
              avoidAsphalt: strict,
              avoidMarsh: strict,
              avoidDistricts,
              requireFlat: strict,
              requireClear5x5: !tightPack,
            })
          ) {
            continue;
          }
          const info = getSpawnPathInfo(tx, tz);
          if (info.minWalk < minSpawnDist || info.minWalk >= FIELD_DIST_UNREACHABLE) continue;
          if (pCount >= 2 && info.contestedDiff > diffCap) continue;
          out.push({ tx, tz, idx: tz * MAP_SIZE + tx, contestedDiff: info.contestedDiff });
        }
      }
      return out;
    };

    const peerReqSq = minPeerDist * minPeerDist;
    const pickFromCands = (cands: Cand[], needed: number, peerScale: number, existing: WorldTilePoint[]): Cand[] => {
      const picked: Cand[] = [];
      for (let slot = 0; slot < needed; slot++) {
        let bestCand: Cand | null = null;
        let bestScore = -Infinity;
        for (let ci = 0; ci < cands.length; ci++) {
          const c = cands[ci];
          let minSq = Infinity;
          for (let k = 0; k < existing.length; k++) {
            const sq = (c.tx - existing[k].tx) ** 2 + (c.tz - existing[k].tz) ** 2;
            if (sq < minSq) minSq = sq;
          }
          for (let k = 0; k < picked.length; k++) {
            const sq = (c.tx - picked[k].tx) ** 2 + (c.tz - picked[k].tz) ** 2;
            if (sq < minSq) minSq = sq;
          }
          if ((existing.length > 0 || picked.length > 0) && minSq < peerReqSq * peerScale) continue;
          const distScore =
            existing.length === 0 && picked.length === 0
              ? Math.min(3600, (c.tx - cx) ** 2 + (c.tz - cz) ** 2)
              : Math.min(3600, minSq);
          const score = distScore - c.contestedDiff * 2400;
          if (score > bestScore) {
            bestScore = score;
            bestCand = c;
          }
        }
        if (!bestCand) break;
        picked.push(bestCand);
      }
      return picked;
    };

    const passSpecs: ReadonlyArray<{
      strict: boolean;
      diffCap: number;
      stride: number;
      avoidDistricts: boolean;
      tightPack: boolean;
    }> = [
      { strict: true, diffCap: Math.min(maxDiff, 0.09), stride: 2, avoidDistricts: true, tightPack: false },
      { strict: false, diffCap: maxDiff, stride: 2, avoidDistricts: true, tightPack: false },
      { strict: false, diffCap: 0.125, stride: 1, avoidDistricts: false, tightPack: false },
      { strict: false, diffCap: 0.135, stride: 1, avoidDistricts: false, tightPack: true },
    ];
    const peerScales = [0.45, 0.25, 0.1, 0.02, 0.005];

    const chosen: WorldTilePoint[] = [];
    for (let pi = 0; pi < passSpecs.length && chosen.length < count; pi++) {
      const ps = passSpecs[pi];
      const cands = collectCands(ps.strict, ps.diffCap, ps.stride, ps.avoidDistricts, ps.tightPack);
      if (cands.length === 0) continue;
      for (let si = 0; si < peerScales.length && chosen.length < count; si++) {
        const picked = pickFromCands(cands, count - chosen.length, peerScales[si], chosen);
        for (let k = 0; k < picked.length; k++) {
          chosen.push(
            commitPlacedPoint(
              picked[k].tx,
              picked[k].tz,
              ps.tightPack ? Math.min(reserveRadius, 2.8) : reserveRadius,
              avoidRadius
            )
          );
        }
      }
    }
    return chosen;
  };

  const placeMirroredPerPlayer = (opts: {
    minSpawnDist?: number;
    minPeerDist?: number;
    reserveRadius?: number;
    avoidRadius?: number;
    partnerPoints?: ReadonlyArray<WorldTilePoint>;
  }): Array<WorldTilePoint | null> => {
    const minSpawnDist = opts.minSpawnDist ?? 18.5;
    const minPeerDist = opts.minPeerDist ?? 10.0;
    const reserveRadius = opts.reserveRadius ?? 4.0;
    const avoidRadius = opts.avoidRadius ?? 8.0;
    const partnerPoints = opts.partnerPoints || [];

    interface SpawnCand {
      tx: number;
      tz: number;
      idx: number;
      dist: number;
      isNearest: boolean;
      partnerDistSq: number;
    }

    const gatherForPass = (strict: boolean): SpawnCand[][] => {
      const perSpawn: SpawnCand[][] = Array.from({ length: pCount }, () => []);
      for (let tz = 7; tz < MAP_SIZE - 7; tz += 2) {
        for (let tx = 7; tx < MAP_SIZE - 7; tx += 2) {
          if (
            !canUseTile(tx, tz, {
              minSpawnDist,
              minPeerDist: Math.min(minPeerDist, 8.0),
              avoidAsphalt: strict,
              avoidMarsh: strict,
              avoidDistricts: strict,
              requireFlat: strict,
              requireClear5x5: true,
            })
          ) {
            continue;
          }
          const info = getSpawnPathInfo(tx, tz);
          if (info.minWalk < minSpawnDist || info.minWalk >= FIELD_DIST_UNREACHABLE) continue;
          const idx = tz * MAP_SIZE + tx;
          for (let s = 0; s < pCount; s++) {
            const ds = spawnPathDists[s][idx];
            if (ds < minSpawnDist || ds >= FIELD_DIST_UNREACHABLE || ds > 54) continue;
            const partner = partnerPoints[s];
            const partnerDistSq = partner ? (tx - partner.tx) ** 2 + (tz - partner.tz) ** 2 : 0;
            perSpawn[s].push({
              tx,
              tz,
              idx,
              dist: ds,
              isNearest: info.nearestSpawn === s,
              partnerDistSq,
            });
          }
        }
      }
      return perSpawn;
    };

    const strictPerSpawn = gatherForPass(true);
    const relaxedPerSpawn = gatherForPass(false);
    const perSpawn = strictPerSpawn.map((list, s) => {
      const ownStrict = list.filter((c) => c.isNearest);
      if (ownStrict.length > 0) return ownStrict;
      const ownRelaxed = relaxedPerSpawn[s].filter((c) => c.isNearest);
      if (ownRelaxed.length > 0) return ownRelaxed;
      return list.length > 0 ? list : relaxedPerSpawn[s];
    });

    if (perSpawn.some((l) => l.length === 0)) {
      return perSpawn.map((l) => (l[0] ? commitPlacedPoint(l[0].tx, l[0].tz, reserveRadius, avoidRadius) : null));
    }

    let bestTuple: SpawnCand[] | null = null;
    let bestSpread = Infinity;
    let bestPrefPenalty = Infinity;
    const peerSq = minPeerDist * minPeerDist;

    for (let targetD = 20; targetD <= 46; targetD++) {
      const picked: SpawnCand[] = [];
      let valid = true;
      for (let s = 0; s < pCount; s++) {
        const list = perSpawn[s];
        let bestC: SpawnCand | null = null;
        let bestScore = Infinity;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          let tooClose = false;
          for (let k = 0; k < picked.length; k++) {
            if ((c.tx - picked[k].tx) ** 2 + (c.tz - picked[k].tz) ** 2 < peerSq) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;
          const diff = Math.abs(c.dist - targetD);
          // Light preference for separating watch_post from same player's substation
          const partnerPen = partnerPoints[s] && c.partnerDistSq < 18 * 18 ? 2.5 : 0;
          const score = diff + partnerPen;
          if (score < bestScore) {
            bestScore = score;
            bestC = c;
          }
        }
        if (!bestC) {
          valid = false;
          break;
        }
        picked.push(bestC);
      }
      if (!valid || picked.length !== pCount) continue;

      let minD = Infinity;
      let maxD = 0;
      let sumD = 0;
      let partnerTooClose = 0;
      for (let s = 0; s < pCount; s++) {
        const d = picked[s].dist;
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
        sumD += d;
        if (partnerPoints[s] && picked[s].partnerDistSq < 14 * 14) partnerTooClose++;
      }
      const meanD = sumD / pCount;
      const spread = (maxD - minD) / Math.max(1, meanD);
      const prefPenalty = Math.abs(targetD - 27) * 0.001 + partnerTooClose * 0.03;
      if (spread < bestSpread - 1e-6 || (Math.abs(spread - bestSpread) <= 1e-6 && prefPenalty < bestPrefPenalty)) {
        bestSpread = spread;
        bestPrefPenalty = prefPenalty;
        bestTuple = picked;
      }
    }

    if (!bestTuple) {
      return perSpawn.map((l) => (l[0] ? commitPlacedPoint(l[0].tx, l[0].tz, reserveRadius, avoidRadius) : null));
    }

    return bestTuple.map((c) => commitPlacedPoint(c.tx, c.tz, reserveRadius, avoidRadius));
  };

  // 1. Sacred Resonator Sites (3 widely scattered pads across map, or explicit elevated plateau pads)
  const sacredTargets: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitSacred)
    ? [...extraHints.explicitSacred]
    : scatterSectorPoints({
        rng: featRng,
        count: 3,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 46,
        minSpawnDist: 28,
        requireFlat: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p): ExplicitCoordEntry => [p.tx, p.tz]);
  if (sacredTargets.length < 3) {
    const fallbackSacred: ExplicitCoordEntry[] = [
      [cx, cz - sc(32)],
      [cx - sc(30), cz + sc(26)],
      [cx + sc(30), cz + sc(26)],
    ];
    while (sacredTargets.length < 3) sacredTargets.push(fallbackSacred[sacredTargets.length]);
  }
  const sacredSites: MapHazardAnchor[] = [];
  for (let i = 0; i < sacredTargets.length; i++) {
    const [tx, tz] = sacredTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 8.0,
      reserveRadius: 4.5,
      avoidMarsh: true,
      requireFlat: true,
      minHeight: extraHints.sacredMinHeight,
    });
    if (pt) {
      sacredSites.push({ id: `sacred_${i}`, ...pt, radius: 4.0 });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 10.0 });
    }
  }

  // 2. 4 Distinct Neutral Tech Landmarks (contested ground <= 15% diff, >= 18t from spawns)
  const landmarkKinds = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];
  const techLandmarks: MapTechLandmarkAnchor[] = [];
  if (Array.isArray(extraHints.explicitLandmarks)) {
    for (let i = 0; i < landmarkKinds.length; i++) {
      const kind = landmarkKinds[i];
      const entry = extraHints.explicitLandmarks[i];
      if (!entry) continue;
      const pt = placeAnchor(entry[0], entry[1], {
        minSpawnDist: 18.0,
        minPeerDist: 8.0,
        reserveRadius: 4.5,
        avoidAsphalt: true,
        avoidMarsh: true,
        requireFlat: true,
      });
      if (pt) {
        techLandmarks.push({ id: kind, type: kind, kind, ...pt });
        avoidList.push({ tx: pt.tx, tz: pt.tz, r: 9.0 });
      }
    }
  } else {
    const contestedPts = placeContestedPoints(landmarkKinds.length, {
      minSpawnDist: 18.5,
      minPeerDist: 34.0,
      reserveRadius: 4.5,
      avoidRadius: 9.0,
      maxDiff: 0.11,
    });
    for (let i = 0; i < landmarkKinds.length; i++) {
      const kind = landmarkKinds[i];
      let pt: WorldTilePoint | null = contestedPts[i] ?? null;
      if (!pt) {
        const fb = scatterSectorPoints({
          rng: featRng,
          count: 1,
          spawns,
          walkGrid,
          biomes,
          heights,
          avoidPoints: avoidList,
          minPeerDist: 28,
          minSpawnDist: 18.5,
          requireFlat: true,
          avoidAsphalt: true,
          avoidMarsh: true,
          usedCrystalSet,
        })[0];
        if (fb) {
          pt = placeAnchor(fb.tx, fb.tz, {
            minSpawnDist: 18.0,
            minPeerDist: 8.0,
            reserveRadius: 4.5,
            avoidAsphalt: true,
            avoidMarsh: true,
            requireFlat: true,
          });
        }
      }
      if (pt) {
        techLandmarks.push({ id: kind, type: kind, kind, ...pt });
        avoidList.push({ tx: pt.tx, tz: pt.tz, r: 9.0 });
      }
    }
  }

  // 2b. Mirrored per-player Substations (+60 power) & Watch Posts (10u radar) with unique IDs (#56)
  const substationPts = placeMirroredPerPlayer({
    minSpawnDist: 18.5,
    minPeerDist: 10.0,
    reserveRadius: 4.0,
    avoidRadius: 8.0,
  });
  const placedSubstations: WorldTilePoint[] = [];
  for (let s = 0; s < substationPts.length; s++) {
    const pt = substationPts[s];
    if (pt) {
      placedSubstations.push(pt);
      techLandmarks.push({ id: `substation_${s}`, type: 'substation', kind: 'substation', ...pt });
    }
  }

  const watchPostPts = placeMirroredPerPlayer({
    minSpawnDist: 18.5,
    minPeerDist: 10.0,
    reserveRadius: 4.0,
    avoidRadius: 8.0,
    partnerPoints: placedSubstations,
  });
  for (let s = 0; s < watchPostPts.length; s++) {
    const pt = watchPostPts[s];
    if (pt) {
      techLandmarks.push({ id: `watch_post_${s}`, type: 'watch_post', kind: 'watch_post', ...pt });
    }
  }

  // 3. Singularity Relic Spawns (3-5 widely dispersed across the map; never clumped in center)
  const relicCount = pCount >= 6 ? 5 : pCount >= 4 ? 4 : 3;
  const relicTargets: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitRelics)
    ? [...extraHints.explicitRelics]
    : scatterSectorPoints({
        rng: featRng,
        count: relicCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 40,
        minSpawnDist: 27,
        allowRareFringe: false,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p): ExplicitCoordEntry => [p.tx, p.tz]);
  if (relicTargets.length < relicCount) {
    const fallbackRelics: ExplicitCoordEntry[] = [
      [cx, cz - sc(36)],
      [cx - sc(34), cz + sc(30)],
      [cx + sc(34), cz + sc(30)],
      [cx - sc(42), cz],
      [cx + sc(42), cz],
    ];
    while (relicTargets.length < relicCount) relicTargets.push(fallbackRelics[relicTargets.length]);
  }
  const relicSpawns: MapFeatureAnchor[] = [];
  for (let i = 0; i < relicTargets.length; i++) {
    const [tx, tz] = relicTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidMarsh: true,
    });
    if (pt) {
      relicSpawns.push({ id: `relic_${i}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 8.0 });
    }
  }

  // 4. Guarded Corporate Vaults (4-6 coords widely dispersed; rare fringe allowed)
  const vaultCount = pCount >= 6 ? 6 : pCount === 4 ? 5 : 4;
  const vaultTargets: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitVaults)
    ? extraHints.explicitVaults
    : scatterSectorPoints({
        rng: featRng,
        count: vaultCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 38,
        minSpawnDist: 26,
        allowRareFringe: true,
        rareUsedRef,
        requireFlat: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p): ExplicitCoordEntry => [p.tx, p.tz]);
  const vaultSpawns: MapFeatureAnchor[] = [];
  for (let i = 0; i < vaultTargets.length; i++) {
    const [tx, tz] = vaultTargets[i];
    const pt = placeAnchor(tx, tz, {
      minPeerDist: 7.5,
      reserveRadius: 4.0,
      avoidMarsh: true,
      requireFlat: true,
    });
    if (pt) {
      vaultSpawns.push({ id: `vault_${i}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 8.0 });
    }
  }

  // 5. Maglev Freight Route & Waystations (closed loop + 2-4 waystations)
  const rawRoute = Array.isArray(extraHints.explicitMaglev)
    ? extraHints.explicitMaglev
    : scPairs([
        [72, 30],
        [98, 36],
        [112, 54],
        [112, 90],
        [98, 108],
        [72, 114],
        [46, 108],
        [32, 90],
        [32, 54],
        [46, 36],
      ]);
  const maglevRoute = rawRoute.map(([rtx, rtz]) => {
    const tx = clamp(Math.round(rtx), 6, MAP_SIZE - 7);
    const tz = clamp(Math.round(rtz), 6, MAP_SIZE - 7);
    const w = map.tileToWorld(tx, tz);
    return { tx, tz, x: w.x, z: w.z };
  });
  avoidMaglevBridgeIntersections(maglevRoute, bridges, map);

  const waystationSpecs: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitWaystations)
    ? extraHints.explicitWaystations
    : scPairs<[number]>(
        pCount <= 2
          ? [
              [72, 30, 0],
              [72, 114, 5],
            ]
          : pCount === 3
            ? [
                [72, 30, 0],
                [112, 90, 3],
                [32, 90, 7],
              ]
            : [
                [72, 30, 0],
                [112, 72, 2],
                [72, 114, 5],
                [32, 72, 8],
              ]
      );
  const waystations: MapWaystationAnchor[] = [];
  for (let i = 0; i < waystationSpecs.length; i++) {
    const [wtx, wtz, rIdx] = waystationSpecs[i];
    const mappedWp =
      !Array.isArray(extraHints.explicitWaystations) && maglevRoute.length > 0
        ? maglevRoute[clamp(Number(rIdx ?? i), 0, maglevRoute.length - 1)]
        : null;
    const pt = placeAnchor(mappedWp ? mappedWp.tx : wtx, mappedWp ? mappedWp.tz : wtz, {
      minSpawnDist: 18.5,
      minPeerDist: 7.0,
      reserveRadius: 4.0,
      maxSearch: sc(34),
      requireFlat: true,
    });
    if (pt) {
      waystations.push({ id: `waystation_${i}`, ...pt, routeIndex: Number(rIdx ?? i) });
    }
  }

  // 6. Garrison Urban Strongpoints (4-6)
  const garrisonTargets = Array.isArray(extraHints.explicitGarrisons)
    ? extraHints.explicitGarrisons
    : scPairs(
        pCount >= 4 || map.id === 'maglev_ringline'
          ? [
              [40, 56],
              [103, 87],
              [56, 103],
              [87, 40],
              [56, 40],
              [87, 103],
            ]
          : [
              [40, 56],
              [103, 87],
              [56, 103],
              [87, 40],
            ]
      );
  const garrisons: MapGarrisonAnchor[] = [];
  for (let i = 0; i < garrisonTargets.length; i++) {
    const [gtx, gtz] = garrisonTargets[i];
    const pt = placeAnchor(gtx, gtz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidAsphalt: true,
      avoidMarsh: true,
      requireFlat: true,
    });
    if (pt) {
      garrisons.push({
        id: `garrison_${i}`,
        type: i % 2 === 0 ? 'garrison_strongpoint' : 'precinct_bunker',
        ...pt,
        maxOccupants: 4,
      });
    }
  }

  // Contested Fortified Ruins (2 total, keeping substation + watch_post + fortified_ruin + cryo_pump_station <= 2*N + 4)
  const ruinCount = 2;
  const ruinPts = placeContestedPoints(ruinCount, {
    minSpawnDist: 18.5,
    minPeerDist: 22,
    reserveRadius: 3.5,
    avoidRadius: 8.0,
    maxDiff: 0.11,
  });
  for (let i = 0; i < ruinPts.length; i++) {
    garrisons.push({
      id: `fortified_ruin_${i}`,
      type: 'fortified_ruin',
      ...ruinPts[i],
      maxOccupants: 3,
    });
  }

  // 7. Collapsible Urban Chokepoints (2-4 avenue gantry/arch tiles)
  const chokeTargets = scPairs<['z' | 'x']>([
    [44, 72, 'z'],
    [99, 72, 'z'],
    [72, 44, 'x'],
    [72, 99, 'x'],
  ]).slice(0, pCount >= 4 ? 4 : 3);
  const collapsibleChokes: MapChokeAnchor[] = [];
  for (let i = 0; i < chokeTargets.length; i++) {
    const [ctx, ctz, axis] = chokeTargets[i];
    const pt = placeAnchor(ctx, ctz, {
      minPeerDist: 8.0,
      reserveRadius: 3.0,
      requireAsphalt: true,
      allowOnBridge: false,
    });
    if (pt) {
      if (map.worldGraph) {
        const hits = findRoadLinksAtTile(map.worldGraph, pt.tx, pt.tz, 4.5);
        const wouldDisconnect = hits.some(
          (h) =>
            (h.link.cls === 'highway' || h.link.cls === 'arterial') &&
            !hasAlternateRoadRoute(map.worldGraph!, h.link.id, h.link.from, h.link.to)
        );
        if (wouldDisconnect) continue;
      }
      const tiles: TilePoint[] = [];
      for (let off = -1; off <= 1; off++) {
        const ttx = axis === 'z' ? pt.tx : pt.tx + off;
        const ttz = axis === 'z' ? pt.tz + off : pt.tz;
        if (ttx >= 2 && ttx < MAP_SIZE - 2 && ttz >= 2 && ttz < MAP_SIZE - 2 && walkGrid[ttz * MAP_SIZE + ttx] === 1) {
          tiles.push({ tx: ttx, tz: ttz });
        }
      }
      if (tiles.length === 0) tiles.push({ tx: pt.tx, tz: pt.tz });
      collapsibleChokes.push({
        id: `choke_${i}`,
        type: i % 2 === 0 ? 'collapsible_gantry' : 'holo_arch',
        ...pt,
        axis,
        tiles,
      });
    }
  }

  // 8. Outskirts & Median Supply Caches (8-14 coords widely scattered)
  const cacheTargetCount = pCount >= 4 ? 12 : 10;
  const cacheTargets = scatterSectorPoints({
    rng: featRng,
    count: cacheTargetCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints: avoidList,
    minPeerDist: 24,
    minSpawnDist: 24,
    allowRareFringe: true,
    rareUsedRef,
    avoidMarsh: true,
    usedCrystalSet,
  }).map((p) => [p.tx, p.tz]);
  const cacheSpawns: MapFeatureAnchor[] = [];
  for (let i = 0; i < cacheTargets.length && cacheSpawns.length < cacheTargetCount; i++) {
    const [stx, stz] = cacheTargets[i];
    const pt = placeAnchor(stx, stz, {
      minPeerDist: 5.5,
      reserveRadius: 2.5,
      avoidMarsh: true,
    });
    if (pt) {
      cacheSpawns.push({ id: `cache_${cacheSpawns.length}`, ...pt });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 5.5 });
    }
  }

  map.relicSpawns = relicSpawns;
  map.cacheSpawns = cacheSpawns;
  map.vaultSpawns = vaultSpawns;
  map.techLandmarks = techLandmarks;
  map.maglevRoute = maglevRoute;
  map.waystations = waystations;
  map.bridges = bridges;
  const viaducts = buildMapViaducts(map, usedCrystalSet);
  map.viaducts = viaducts;
  map.garrisons = garrisons;
  map.sacredSites = sacredSites;
  map.collapsibleChokes = collapsibleChokes;

  if (map.worldGraph) {
    attachBridgeIdsToCrossings(map.worldGraph, [...bridges, ...viaducts]);
    registerMaglevLinks(map.worldGraph, maglevRoute, true);
  }

  // 9. Wave 2 Environmental Hazards & Interactive Nodes (stealthParks, geoVents, cryoLeaks, streetTransformers)
  const mapMid = MAP_SIZE * 0.5;
  const inwardOffset = (cx: number, cz: number, radius: number): ExplicitCoordEntry => {
    let dx = mapMid - cx;
    let dz = mapMid - cz;
    const mag = Math.hypot(dx, dz);
    if (mag < 1e-3) {
      dx = 1;
      dz = 0;
    } else {
      dx /= mag;
      dz /= mag;
    }
    return [
      clamp(Math.round(cx + dx * radius), 14, MAP_SIZE - 15),
      clamp(Math.round(cz + dz * radius), 14, MAP_SIZE - 15),
    ];
  };
  const selectSymmetricPoints = <T extends { tx?: number; tz?: number; cx?: number; cz?: number }>(
    items: readonly T[],
    maxPick: number
  ): T[] => {
    if (items.length <= 1 || maxPick <= 0) return items.slice(0, maxPick);
    const getCoord = (item: T): [number, number] => [item.tx ?? item.cx ?? mapMid, item.tz ?? item.cz ?? mapMid];
    // Find well-mirrored opposite pairs around map center first so spawns stay balanced
    const used = new Set<number>();
    const out: T[] = [];
    const pairs: Array<{ i: number; j: number; err: number; rSum: number }> = [];
    for (let i = 0; i < items.length; i++) {
      const [ax, az] = getCoord(items[i]);
      for (let j = i + 1; j < items.length; j++) {
        const [bx, bz] = getCoord(items[j]);
        const err = Math.hypot(ax + bx - MAP_SIZE, az + bz - MAP_SIZE);
        if (err <= 26) {
          const rSum = Math.hypot(ax - mapMid, az - mapMid) + Math.hypot(bx - mapMid, bz - mapMid);
          pairs.push({ i, j, err, rSum });
        }
      }
    }
    pairs.sort((a, b) => a.err - b.err || a.rSum - b.rSum || a.i - b.i);
    for (let pi = 0; pi < pairs.length && out.length + 2 <= maxPick; pi++) {
      const { i, j } = pairs[pi];
      if (used.has(i) || used.has(j)) continue;
      used.add(i);
      used.add(j);
      out.push(items[i], items[j]);
    }
    if (out.length < maxPick) {
      const rest = items
        .map((item, idx) => {
          const [x, z] = getCoord(item);
          return { item, idx, cDist: Math.hypot(x - mapMid, z - mapMid) };
        })
        .filter((e) => !used.has(e.idx) && (e.cDist <= 22 || out.length === 0))
        .sort((a, b) => a.cDist - b.cDist || a.idx - b.idx);
      if (rest.length > 0 && out.length < maxPick) {
        out.push(rest[0].item);
      }
    }
    return out;
  };

  const parkCount = pCount >= 4 ? 4 : 3;
  const parkTargets: ExplicitCoordEntry[] = [];
  if (Array.isArray(extraHints.explicitStealthParks)) {
    parkTargets.push(...extraHints.explicitStealthParks);
  } else {
    // Ground stealth bio-parks along symmetric bio-civic district fringes first, then fill with sector scatter
    const bioDistricts = selectSymmetricPoints(
      (map.urbanDistricts || []).filter((d) => d.kind === 'bio_civic'),
      parkCount
    );
    for (let bi = 0; bi < bioDistricts.length && parkTargets.length < parkCount; bi++) {
      const bd = bioDistricts[bi];
      const r = Math.max(7, Math.round(bd.radius + 5));
      parkTargets.push(inwardOffset(bd.cx, bd.cz, r));
    }
    if (parkTargets.length < parkCount) {
      const scatteredParks = scatterSectorPoints({
        rng: featRng,
        count: parkCount - parkTargets.length,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidAsphalt: true,
        avoidMarsh: false,
        usedCrystalSet,
      });
      for (const p of scatteredParks) parkTargets.push([p.tx, p.tz]);
    }
  }
  const stealthParks: MapHazardAnchor[] = [];
  for (let i = 0; i < parkTargets.length; i++) {
    const [ptx, ptz] = parkTargets[i];
    const pt = placeAnchor(ptx, ptz, {
      minPeerDist: 6.5,
      reserveRadius: 3.5,
      avoidAsphalt: true,
      avoidMarsh: false,
      requireClear5x5: true,
      avoidDistricts: true,
    });
    if (pt) {
      stealthParks.push({
        id: `stealth_park_${stealthParks.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.stealthPark.defaultRadius,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.5 });
    }
  }

  const ventTargets: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitGeoVents)
    ? extraHints.explicitGeoVents
    : scatterSectorPoints({
        rng: featRng,
        count: 4,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidAsphalt: true,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p): ExplicitCoordEntry => [p.tx, p.tz]);
  const geoVents: MapHazardAnchor[] = [];
  for (let i = 0; i < ventTargets.length; i++) {
    const [vtx, vtz] = ventTargets[i];
    const pt = placeAnchor(vtx, vtz, {
      minPeerDist: 6.5,
      reserveRadius: 3.0,
      avoidAsphalt: true,
      avoidMarsh: true,
    });
    if (pt) {
      geoVents.push({
        id: `geo_vent_${geoVents.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.geoVent.defaultRadius,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.5 });
    }
  }

  // Cap sealable cryo_pump_station anchors at 2 so total new rule anchors <= 2 * spawnCount + 4
  const cryoCount = 2;
  const rawCryoTargets: ExplicitCoordEntry[] = Array.isArray(extraHints.explicitCryoLeaks)
    ? extraHints.explicitCryoLeaks
    : scatterSectorPoints({
        rng: featRng,
        count: cryoCount,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 32,
        minSpawnDist: 25,
        allowRareFringe: true,
        rareUsedRef,
        avoidMarsh: true,
        usedCrystalSet,
      }).map((p): ExplicitCoordEntry => [p.tx, p.tz]);
  const cryoTargets = rawCryoTargets.slice(0, cryoCount);
  const cryoLeaks: MapHazardAnchor[] = [];
  for (let i = 0; i < cryoTargets.length; i++) {
    const [ctx2, ctz2] = cryoTargets[i];
    const pt = placeAnchor(ctx2, ctz2, {
      minPeerDist: 6.0,
      reserveRadius: 3.0,
      avoidMarsh: true,
    });
    if (pt) {
      let pumpPt: WorldTilePoint = pt;
      const baseH = heights[pt.tz * MAP_SIZE + pt.tx];
      const pumpOffsets: ReadonlyArray<readonly [number, number]> = [
        [3, 0],
        [-3, 0],
        [0, 3],
        [0, -3],
        [3, 2],
        [-3, 2],
        [3, -2],
        [-3, -2],
        [4, 0],
        [-4, 0],
        [0, 4],
        [0, -4],
      ];
      for (let oi = 0; oi < pumpOffsets.length; oi++) {
        const ptx = pt.tx + pumpOffsets[oi][0];
        const ptz = pt.tz + pumpOffsets[oi][1];
        if (
          canUseTile(ptx, ptz, {
            minSpawnDist: 18.5,
            minPeerDist: 3.5,
            avoidAsphalt: true,
            avoidMarsh: true,
          }) &&
          Math.abs(heights[ptz * MAP_SIZE + ptx] - baseH) <= 0.85
        ) {
          const pw = map.tileToWorld(ptx, ptz);
          pumpPt = { tx: ptx, tz: ptz, x: pw.x, z: pw.z };
          placedPoints.push({ tx: ptx, tz: ptz, r: 2.5 });
          break;
        }
      }
      cryoLeaks.push({
        id: `cryo_leak_${cryoLeaks.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.cryoLeak.defaultRadius,
        pumpTx: pumpPt.tx,
        pumpTz: pumpPt.tz,
        pumpX: pumpPt.x,
        pumpZ: pumpPt.z,
      });
      avoidList.push({ tx: pt.tx, tz: pt.tz, r: 6.0 });
    }
  }

  const transformerCount = pCount >= 4 ? 6 : 4;
  const transformerTargets: ExplicitCoordEntry[] = [];
  if (Array.isArray(extraHints.explicitTransformers)) {
    transformerTargets.push(...extraHints.explicitTransformers);
  } else {
    // Anchor initial street transformers symmetrically near mirrored substations / district entries before scattering remaining nodes
    const substationAnchors = selectSymmetricPoints(
      techLandmarks.filter((l) => l.type === 'substation'),
      Math.min(2, transformerCount)
    );
    for (let si = 0; si < substationAnchors.length && transformerTargets.length < Math.min(2, transformerCount); si++) {
      const sub = substationAnchors[si];
      transformerTargets.push(inwardOffset(sub.tx, sub.tz, 5));
    }
    const districtsAll = selectSymmetricPoints(
      map.urbanDistricts || [],
      Math.max(0, Math.min(2, transformerCount - transformerTargets.length))
    );
    for (let di = 0; di < districtsAll.length && transformerTargets.length < Math.min(4, transformerCount); di++) {
      const d = districtsAll[di];
      const r = Math.max(6, Math.round(d.radius + 2));
      transformerTargets.push(inwardOffset(d.cx, d.cz, r));
    }
    if (transformerTargets.length < transformerCount) {
      const scatteredXformers = scatterSectorPoints({
        rng: featRng,
        count: transformerCount - transformerTargets.length,
        spawns,
        walkGrid,
        biomes,
        heights,
        avoidPoints: avoidList,
        minPeerDist: 28,
        minSpawnDist: 24,
        allowRareFringe: true,
        rareUsedRef,
        avoidMarsh: true,
        usedCrystalSet,
      });
      for (const p of scatteredXformers) transformerTargets.push([p.tx, p.tz]);
    }
  }
  const streetTransformers: MapHazardAnchor[] = [];
  for (let i = 0; i < transformerTargets.length; i++) {
    const [ttx, ttz] = transformerTargets[i];
    const pt = placeAnchor(ttx, ttz, {
      minPeerDist: 6.0,
      reserveRadius: 2.5,
      requireAsphalt: false,
      avoidMarsh: true,
    });
    if (pt) {
      streetTransformers.push({
        id: `transformer_${streetTransformers.length}`,
        ...pt,
        radius: WAVE2_HAZARD_CONFIG.streetTransformer.defaultRadius,
        hp: WAVE2_HAZARD_CONFIG.streetTransformer.hp,
      });
    }
  }

  map.stealthParks = stealthParks;
  map.geoVents = geoVents;
  map.cryoLeaks = cryoLeaks;
  map.streetTransformers = streetTransformers;

  // Seed cohesive warning-hued ambient emitters on geological vents, cryo leaks, transformers, acid seeps & stealth parks
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    pushAmbientEmitter(map, gv.x, gv.z, 'vent', 1.0, '#ff9914');
    pushAmbientEmitter(map, gv.x + 0.65, gv.z - 0.65, 'steam', 0.85, '#ff9914');
  }
  for (let i = 0; i < cryoLeaks.length; i++) {
    const cl = cryoLeaks[i];
    pushAmbientEmitter(map, cl.x, cl.z, 'mist', 0.9, '#aaf4ff');
  }
  for (let i = 0; i < streetTransformers.length; i++) {
    const st = streetTransformers[i];
    pushAmbientEmitter(map, st.x, st.z, 'hologram', 0.85, '#b34dff');
  }
  for (let i = 0; i < (map.seepNodes || []).length && i < 4; i++) {
    const sn = map.seepNodes[i];
    const sw = map.tileToWorld(sn.tx, sn.tz);
    pushAmbientEmitter(map, sw.x, sw.z, 'mist', 0.8, '#66ff33');
  }
  for (let i = 0; i < stealthParks.length; i++) {
    const sp = stealthParks[i];
    pushAmbientEmitter(map, sp.x, sp.z, 'mist', 0.78, '#38f2a0');
  }
  for (let i = 0; i < vaultSpawns.length; i++) {
    const v = vaultSpawns[i];
    pushAmbientEmitter(map, v.x, v.z, 'hologram', 0.85, '#ffd04a');
  }
  const waterfallSites = detectWaterfallSites(map);
  for (let i = 0; i < waterfallSites.length; i++) {
    const wf = waterfallSites[i];
    const w = map.tileToWorld(wf.waterTx, wf.waterTz);
    pushAmbientEmitter(map, w.x, w.z, 'mist', 0.95, '#7ef2ff');
  }
}

interface WaterfallSite {
  waterTx: number;
  waterTz: number;
  bankTx: number;
  bankTz: number;
  yaw: number;
}

function detectWaterfallSites(map: GameMapLike): WaterfallSite[] {
  const { biomes, heights, spawns } = map;
  const sites: WaterfallSite[] = [];
  for (let tz = 6; tz < MAP_SIZE - 6 && sites.length < 6; tz += 3) {
    for (let tx = 6; tx < MAP_SIZE - 6 && sites.length < 6; tx += 3) {
      const idx = tz * MAP_SIZE + tx;
      if (biomes[idx] !== BIOME.WATER && biomes[idx] !== BIOME.SEEP) continue;
      if (minDistToSpawns(tx, tz, spawns) < 18) continue;
      if (sites.some((s) => Math.hypot(s.waterTx - tx, s.waterTz - tz) < 18)) continue;

      const waterH = heights[idx];
      let bestDrop = 0;
      let bankTx = -1;
      let bankTz = -1;
      for (const [dx, dz] of [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ]) {
        const bx = tx + dx;
        const bz = tz + dz;
        const bIdx = bz * MAP_SIZE + bx;
        const drop = heights[bIdx] - waterH;
        if ((biomes[bIdx] === BIOME.CLIFF || drop >= 1.25) && drop > bestDrop) {
          bestDrop = drop;
          bankTx = bx;
          bankTz = bz;
        }
      }
      if (bankTx >= 0) {
        sites.push({
          waterTx: tx,
          waterTz: tz,
          bankTx,
          bankTz,
          yaw: Math.atan2(tx - bankTx, tz - bankTz),
        });
      }
    }
  }
  return sites;
}

/**
 * Frame geological vents, cryo leaks, stealth parks, guarded vaults, transformers,
 * and waterfall basins with cohesive Wave 6 infrastructure without blocking A* paths or build footprints.
 */
export function frameExpansionFeatures(ctx: VignettePlacementContext): void {
  const { map } = ctx;
  const placeIfValid = (
    type: string,
    tx: number,
    tz: number,
    surface: 'land' | 'bank' | 'water_or_seep',
    yaw: number,
    minPeer = 3.0
  ): boolean => {
    const rx = Math.round(tx);
    const rz = Math.round(tz);
    if (!canPlaceOnSurface(ctx, type, rx, rz, surface, { minSpawnDist: 16 })) return false;
    if (!ctx.farEnough(type, rx, rz, minPeer)) return false;
    return ctx.registerProp(type, rx, rz, 0.94, 1.08, yaw, 0.05) !== null;
  };

  // 1. Frame geoVents (keep 3x3 center & south exit apron clear for geotap placement)
  const geoVents = map.geoVents || [];
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    // Passable steamVentGrate on northern/lateral rim tile + retaining wall at safe radius 3
    placeIfValid('steamVentGrate', gv.tx, gv.tz - 2, 'land', 0, 3.5);
    placeIfValid('concreteRetainingWall', gv.tx - 3, gv.tz - 2, 'land', Math.PI * 0.5, 4.0);
    placeIfValid('pipelineSegmentRun', gv.tx + 3, gv.tz - 1, 'land', 0, 4.0);
  }

  // 2. Frame cryoLeaks
  const cryoLeaks = map.cryoLeaks || [];
  for (let i = 0; i < cryoLeaks.length; i++) {
    const cl = cryoLeaks[i];
    placeIfValid('pipelineJunctionValve', cl.tx + 2, cl.tz - 2, 'land', 0.4, 4.0);
    placeIfValid('concreteRetainingWall', cl.tx - 2, cl.tz - 2, 'land', -0.4, 4.0);
  }

  // 3. Frame stealthParks with eco-cyber canopies & pines (radius >= 3 outside anchorClearSet)
  const stealthParks = map.stealthParks || [];
  for (let i = 0; i < stealthParks.length; i++) {
    const sp = stealthParks[i];
    placeIfValid('overgrownConservatoryArch', sp.tx, sp.tz - 3, 'land', 0, 5.0);
    placeIfValid('cyberPineGrove', sp.tx + 3, sp.tz + 2, 'land', 0.6, 3.5);
    placeIfValid('cyberPineGrove', sp.tx - 3, sp.tz + 2, 'land', 2.1, 3.5);
  }

  // 4. Frame guarded vaults with perimeter checkpoint barricades (keep south entrance open)
  const vaults = map.vaultSpawns || [];
  for (let i = 0; i < vaults.length; i++) {
    const v = vaults[i];
    placeIfValid('checkpointBarricade', v.tx - 3, v.tz - 2, 'land', Math.PI * 0.25, 3.5);
    placeIfValid('checkpointBarricade', v.tx + 3, v.tz - 2, 'land', -Math.PI * 0.25, 3.5);
    placeIfValid('jerseyBarrierRun', v.tx - 3, v.tz + 2, 'land', Math.PI * 0.5, 3.5);
    placeIfValid('jerseyBarrierRun', v.tx + 3, v.tz + 2, 'land', Math.PI * 0.5, 3.5);
  }

  // 5. Frame streetTransformers
  const transformers = map.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const tr = transformers[i];
    if (!placeIfValid('jerseyBarrierRun', tr.tx + 2, tr.tz, 'land', 0, 3.5)) {
      placeIfValid('jerseyBarrierRun', tr.tx - 2, tr.tz, 'land', 0, 3.5);
    }
  }

  // 6. Frame waterfall / steep cascade basins
  const waterfalls = detectWaterfallSites(map);
  for (let i = 0; i < waterfalls.length; i++) {
    const wf = waterfalls[i];
    placeIfValid('floatingChannelBuoy', wf.waterTx, wf.waterTz, 'water_or_seep', wf.yaw, 5.0);
    placeIfValid('concreteRetainingWall', wf.bankTx, wf.bankTz, 'bank', wf.yaw, 5.0);
  }
}
