/**
 * Graph-stage planning of utility link dressing (#44, #45).
 *
 * A `power` link is drawn by its pylons and a `pipeline` link by its pipe run and the `pipeBridge`
 * at each place it crosses a road or water. A link that cannot be drawn should not be in the graph,
 * so this stage chooses every pylon, pipe piece and pipe bridge site from terrain alone, and drops the
 * utility links it cannot dress:
 *
 * - a utility link ends at the edge of the district or base build zone it serves, not at its centre;
 * - a power link needs at least two pylons within `PYLON_PATH_REACH` tiles of its path;
 * - a pipeline crossing needs a `pipeBridge` within `PIPE_BRIDGE_SITE_REACH` tiles, with a pipe piece on
 *   both approaches along the link, and a pipeline needs `PIPE_RUN_MIN_COVERAGE` of its run dressed;
 * - two links never share one path.
 *
 * It runs after the expansion anchors exist and before any prop stage, for preview maps too, so a
 * preview and a match map share the same worldGraph. The prop stage places the planned props first,
 * at exactly these sites (`map.utilityPlan`). Pure and deterministic: no randomness, no clock.
 */

import {
  BIOME,
  isInsideSpawnBuildZone,
  minDistToSpawns,
  type GameMapLike,
  type TilePoint,
  type UtilityPlan,
  type UtilityPlanSite,
} from './constants.js';
import { buildDistrictTileIndex } from './networkPlanning.js';
import { buildLinkLaneClearanceMask } from './propPlacement.js';
import {
  PIPE_APPROACH_OFFSET,
  PIPE_APPROACH_REACH,
  PIPE_BRIDGE_SITE_REACH,
  PYLON_PATH_REACH,
  districtRadiusByPlaceId,
  distanceToPath,
  findDistrictHighwayEntries,
  findPipelineCrossings,
  getPlaceById,
  linkPathKey,
  pointAtArcLength,
  polylineCumulative,
  projectOntoPolyline,
  subPolyline,
  type Link,
  type Place,
  type PipelineCrossing,
} from './worldGraph.js';
import { KeyHeap } from './trackRouter.js';

const DEFAULT_GRID_SIZE = 192;

/** Share of a pipeline's run samples that must carry a pipe piece, or the link is dropped. */
export const PIPE_RUN_MIN_COVERAGE = 0.7;

const PYLON_SPACING = 10;
const PIPE_SPACING = 7.5;
const PYLON_MIN_GAP = 6;
const PYLON_REUSE_DIST = 3.5;
const PIPE_MIN_GAP = 4;
const VALVE_MIN_GAP = 16;
const PIPE_BRIDGE_MIN_GAP = 5;
/** A pipe bridge within this many tiles of a crossing stands at it (`isBridgePropOnValidGraphSite`). */
const BRIDGE_AT_CROSSING = 5.5;
/** Run samples this close to a crossing are the bridge's span, not the run. */
const CROSSING_SPAN_CLEAR = 3.5;
/** Base end of a utility link: the first point at least this far (Chebyshev) from the base tile. */
const BASE_CORE_HALF = 10.5;

/** Hard keepout shared by every site: tiles the prop stage reserves before any prop is placed. */
function buildReservedMask(map: GameMapLike, usedTiles: ReadonlySet<number>, sceneRules: boolean): Uint8Array {
  const n = map.size || DEFAULT_GRID_SIZE;
  const mask = new Uint8Array(n * n);
  const mark = (tx: number, tz: number): void => {
    if (tx >= 0 && tx < n && tz >= 0 && tz < n) mask[tz * n + tx] = 1;
  };
  const markDisk = (cx: number, cz: number, r2: number, r: number): void => {
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r2) mark(cx + dx, cz + dz);
  };
  const markSquare = (cx: number, cz: number, r: number): void => {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) mark(cx + dx, cz + dz);
  };
  for (const idx of usedTiles) if (idx >= 0 && idx < mask.length) mask[idx] = 1;
  const crystals = map.initialCrystals || [];
  for (let i = 0; i < crystals.length; i++) markDisk(crystals[i].tx, crystals[i].tz, 2, 2);
  const seeps = map.seepNodes || [];
  for (let i = 0; i < seeps.length; i++) markDisk(seeps[i].tx, seeps[i].tz, 9, 3);
  const salvage = map.salvageNodes || [];
  for (let i = 0; i < salvage.length; i++) markSquare(salvage[i].tx, salvage[i].tz, 3);
  const scrap = map.scrapFields || [];
  for (let i = 0; i < scrap.length; i++) markSquare(scrap[i].tx, scrap[i].tz, 2);
  const anchors = (list: ReadonlyArray<TilePoint> | undefined, r: number): void => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a && Number.isFinite(a.tx) && Number.isFinite(a.tz)) markSquare(a.tx, a.tz, r);
    }
  };
  // The same anchor radii the prop stage reserves (or clears props from) in `populateRichProps`.
  anchors(map.relicSpawns, 1);
  anchors(map.cacheSpawns, 1);
  anchors(map.vaultSpawns, 2);
  anchors(map.techLandmarks, 2);
  anchors(map.waystations, 2);
  anchors(map.garrisons, 2);
  anchors(map.sacredSites, 2);
  anchors(map.collapsibleChokes, 1);
  anchors(map.stealthParks, 2);
  anchors(map.geoVents, 1);
  anchors(map.cryoLeaks, 1);
  anchors(map.streetTransformers, 1);
  // Scene taps keep off the land beside each highway entry to a district: it holds the gateway sign
  // mount (prop stage). The network's own links keep master's sites, so they are not held to it.
  if (sceneRules)
    for (const e of findDistrictHighwayEntries(map.worldGraph, map.urbanDistricts || [])) markDisk(e.tx, e.tz, 20, 4);
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (Number.isFinite(br.kioskTx) && Number.isFinite(br.kioskTz)) markSquare(br.kioskTx, br.kioskTz, 1);
    if (Array.isArray(br.tiles)) for (let j = 0; j < br.tiles.length; j++) mark(br.tiles[j].tx, br.tiles[j].tz);
  }
  return mask;
}

/** Tiles within 2 of a ramp or ford, and the 2-tile tall-prop clearance around crystals and seeps. */
function buildLandKeepout(map: GameMapLike): Uint8Array {
  const n = map.size || DEFAULT_GRID_SIZE;
  const mask = new Uint8Array(n * n);
  const { biomes } = map;
  for (let tz = 0; tz < n; tz++) {
    for (let tx = 0; tx < n; tx++) {
      const b = biomes[tz * n + tx];
      if (b !== BIOME.RAMP && b !== BIOME.FORD) continue;
      for (let dz = -2; dz <= 2; dz++) {
        const z = tz + dz;
        if (z < 0 || z >= n) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const x = tx + dx;
          if (x >= 0 && x < n) mask[z * n + x] = 1;
        }
      }
    }
  }
  const disk = (cx: number, cz: number, r2: number, r: number): void => {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (x >= 0 && x < n && z >= 0 && z < n && dx * dx + dz * dz <= r2) mask[z * n + x] = 1;
      }
    }
  };
  const crystals = map.initialCrystals || [];
  for (let i = 0; i < crystals.length; i++) disk(crystals[i].tx, crystals[i].tz, 5, 2);
  const seeps = map.seepNodes || [];
  for (let i = 0; i < seeps.length; i++) disk(seeps[i].tx, seeps[i].tz, 16, 4);
  const scrap = map.scrapFields || [];
  for (let i = 0; i < scrap.length; i++) disk(scrap[i].tx, scrap[i].tz, 8, 2);
  return mask;
}

function isNearBridgeEndOrSalvage(map: GameMapLike, tx: number, tz: number, pad: number): boolean {
  const salvages = map.salvageNodes || [];
  for (let i = 0; i < salvages.length; i++) {
    if (Math.hypot(tx - salvages[i].tx, tz - salvages[i].tz) <= pad + 1.2) return true;
  }
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) <= pad) return true;
    if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) <= pad) return true;
    if (Math.hypot(tx - br.kioskTx, tz - br.kioskTz) <= 2.2) return true;
  }
  return false;
}

/** Terrain masks shared by every planning round, built once per map; per-tile tests are memoised. */
interface PlanMasks {
  reserved: Uint8Array;
  landKeepout: Uint8Array;
  /** Road, track and maglev cores (`buildLinkLaneClearanceMask`): pylons, pipe pieces and pipe bridges stay off them. */
  laneCore: Uint8Array;
  /**
   * The network pass: a site search that finds nothing off `laneCore` searches again without it, so
   * the network keeps every link and bridge it had before scenes were planned. Scene taps never do.
   */
  laneSoft: boolean;
  districtIndex: Int16Array;
  /** `isInsideSpawnBuildZone`. */
  inSpawnZone: (tx: number, tz: number) => boolean;
  /** `minDistToSpawns`. */
  spawnDist: (tx: number, tz: number) => number;
  /** `isNearBridgeEndOrSalvage(..., 2.5)`. */
  nearBridge: (tx: number, tz: number) => boolean;
}

function buildPlanMasks(map: GameMapLike, usedTiles: ReadonlySet<number>, sceneRules: boolean): PlanMasks {
  const n = map.size || DEFAULT_GRID_SIZE;
  const zone = new Int8Array(n * n).fill(-1);
  const dist = new Float64Array(n * n).fill(-1);
  const bridge = new Int8Array(n * n).fill(-1);
  return {
    reserved: buildReservedMask(map, usedTiles, sceneRules),
    landKeepout: buildLandKeepout(map),
    laneCore: buildLinkLaneClearanceMask(map),
    laneSoft: !sceneRules,
    districtIndex: buildDistrictTileIndex(map),
    inSpawnZone: (tx, tz) => {
      const idx = tz * n + tx;
      if (zone[idx] < 0) zone[idx] = isInsideSpawnBuildZone(tx, tz, map.spawns) ? 1 : 0;
      return zone[idx] === 1;
    },
    spawnDist: (tx, tz) => {
      const idx = tz * n + tx;
      if (dist[idx] < 0) dist[idx] = minDistToSpawns(tx, tz, map.spawns);
      return dist[idx];
    },
    nearBridge: (tx, tz) => {
      const idx = tz * n + tx;
      if (bridge[idx] < 0) bridge[idx] = isNearBridgeEndOrSalvage(map, tx, tz, 2.5) ? 1 : 0;
      return bridge[idx] === 1;
    },
  };
}

interface Sample {
  s: number;
  yaw: number;
  isBend: boolean;
}

/** Arc lengths along `path` at the start, every bend, every `spacing` tiles between, and the end. */
function sampleArc(path: ReadonlyArray<readonly [number, number]>, cum: Float64Array, spacing: number): Sample[] {
  const out: Sample[] = [];
  if (path.length < 2) return out;
  for (let i = 0; i < path.length - 1; i++) {
    const segLen = cum[i + 1] - cum[i];
    if (segLen < 0.5) continue;
    const dx = path[i + 1][0] - path[i][0];
    const dz = path[i + 1][1] - path[i][1];
    const yaw = Math.atan2(dx, dz);
    let isBend = false;
    if (i > 0) {
      const pdx = path[i][0] - path[i - 1][0];
      const pdz = path[i][1] - path[i - 1][1];
      const plen = Math.hypot(pdx, pdz);
      if (plen > 0.5 && (pdx * dx + pdz * dz) / (plen * segLen) < 0.94) isBend = true;
    }
    out.push({ s: cum[i], yaw, isBend });
    const count = Math.floor((segLen - 1.5) / spacing);
    for (let k = 1; k <= count; k++) out.push({ s: cum[i] + k * spacing, yaw, isBend: false });
  }
  const last = path.length - 1;
  out.push({
    s: cum[last],
    yaw: Math.atan2(path[last][0] - path[last - 1][0], path[last][1] - path[last - 1][1]),
    isBend: false,
  });
  return out;
}

/** Arc offsets tried around a sample, nearest first, so a site slides along the link. */
const SLIDE_ALONG: readonly number[] = [0, 1, -1, 2, -2, 3, -3, 4, -4];
const SLIDE_ACROSS: readonly number[] = [0, 1, -1, 2, -2, 3, -3];

function buildSquareOffsets(r: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r) out.push([dx, dz]);
  out.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
  return out;
}
const OFFSETS_R3 = buildSquareOffsets(3);
const OFFSETS_R5 = buildSquareOffsets(5);

/**
 * Cut each utility link end that lies inside the district or base build zone it serves back to the
 * zone edge, so the line ends where the district streets or the base begin. The new end stays within
 * the place's reach. Returns false when nothing is left of the link.
 */
function trimUtilityLinkEnds(link: Link, from: Place, to: Place, radii: ReadonlyMap<number, number>): boolean {
  const path = link.path;
  if (path.length < 2) return false;
  const cum = polylineCumulative(path);
  const total = cum[cum.length - 1];
  const inside = (pl: Place, x: number, z: number): boolean => {
    if (pl.kind === 'base') return Math.max(Math.abs(x - pl.tx), Math.abs(z - pl.tz)) < BASE_CORE_HALF;
    if (pl.kind === 'district') {
      const r = radii.get(pl.id);
      return r !== undefined && Math.hypot(x - pl.tx, z - pl.tz) < r;
    }
    return false;
  };
  let s0 = 0;
  while (s0 < total) {
    const p = pointAtArcLength(path, cum, s0);
    if (!inside(from, p[0], p[1])) break;
    s0 += 0.5;
  }
  let s1 = total;
  while (s1 > s0) {
    const p = pointAtArcLength(path, cum, s1);
    if (!inside(to, p[0], p[1])) break;
    s1 -= 0.5;
  }
  if (s1 - s0 < 3) return false;
  if (s0 === 0 && s1 === total) return true;
  const cut = subPolyline(path, cum, s0, s1);
  if (cut.length < 2) return false;
  link.path = cut;
  return true;
}

/** Drop `dropIds` from the graph, renumber links so `id === index`, and remap stored link ids. */
function dropLinks(map: GameMapLike, dropIds: ReadonlySet<number>): void {
  const graph = map.worldGraph;
  const remap = new Map<number, number>();
  const kept: Link[] = [];
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if (dropIds.has(link.id)) continue;
    remap.set(link.id, kept.length);
    link.id = kept.length;
    kept.push(link);
  }
  graph.links = kept;
  if (map.severedOverpass) {
    const id = remap.get(map.severedOverpass.linkId);
    if (id === undefined) delete map.severedOverpass;
    else map.severedOverpass.linkId = id;
  }
}

interface PlanAttempt {
  plan: UtilityPlan;
  failing: Set<number>;
}

/**
 * Plan sites for the utility links. With `only`, plan just those links (scene taps) and `refit` (links a tap
 * split) on top of `base`, whose sites stay where they are; links outside `only` never fail.
 */
function attemptPlan(
  map: GameMapLike,
  masks: PlanMasks,
  only?: ReadonlySet<Link>,
  base?: UtilityPlan,
  refit?: ReadonlySet<Link>
): PlanAttempt {
  const { reserved, landKeepout, laneCore, laneSoft, districtIndex, inSpawnZone, spawnDist, nearBridge } = masks;
  const n = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  let laneStrict = true;
  const offLaneCores = <T>(search: () => T): T => {
    laneStrict = false;
    const r = search();
    laneStrict = true;
    return r;
  };
  /**
   * A pylon search runs off the lane cores; in the network pass it runs again on them when that finds
   * nothing, so no link loses a pylon it had before scenes were planned.
   */
  const pylonSearch = <T>(search: () => T, found: (r: T) => boolean): T => {
    const r = search();
    return found(r) || !laneSoft ? r : offLaneCores(search);
  };
  /**
   * Pipe bridges and pipe pieces: the network pass keeps the tiles it chose before the lane mask was
   * added (moving a bridge off the kerb breaks its approach pieces and drops pipelines); scene taps
   * stay off the lane cores.
   */
  const pipeSearch = <T>(search: () => T): T => (laneSoft ? offLaneCores(search) : search());
  const isAt = (r: [number, number] | null): boolean => r !== null;
  const { biomes, walkGrid } = map;
  const allCrossings: PipelineCrossing[] = findPipelineCrossings(graph, biomes, n);
  const atCrossing = (tx: number, tz: number): boolean =>
    allCrossings.some(
      (c) => (c.tx - tx) * (c.tx - tx) + (c.tz - tz) * (c.tz - tz) <= BRIDGE_AT_CROSSING * BRIDGE_AT_CROSSING
    );
  // On top of `base`, a pipe bridge whose crossing has moved since (a road split where a spur joins it
  // shifts the crossing) is let go, and that crossing is bridged again below.
  const keep = base ? base.sites.map((st) => st.type !== 'pipeBridge' || atCrossing(st.tx, st.tz)) : [];
  const remap = new Map<number, number>();
  const sites: UtilityPlanSite[] = [];
  if (base) {
    base.sites.forEach((st, i) => {
      if (!keep[i]) return;
      remap.set(i, sites.length);
      sites.push(st);
    });
  }
  const siteTile = new Uint8Array(n * n);
  for (const st of sites) siteTile[st.tz * n + st.tx] = 1;
  const powerRuns: number[][] = base
    ? base.powerRuns.map((r) => r.filter((i) => remap.has(i)).map((i) => remap.get(i) as number))
    : [];
  const failing = new Set<number>();
  const owned = (link: Link): boolean => !only || only.has(link);
  const planned = (link: Link): boolean => owned(link) || Boolean(refit?.has(link));
  /** Mark `link` failing only when it is one of `only`; a base or refitted link keeps its plan whatever happens. */
  const fail = (link: Link | undefined): void => {
    if (link && owned(link)) failing.add(link.id);
  };

  const baseOk = (tx: number, tz: number, minSpawn: number): boolean => {
    if (tx < 4 || tx >= n - 4 || tz < 4 || tz >= n - 4) return false;
    const idx = tz * n + tx;
    if (reserved[idx] || siteTile[idx]) return false;
    const b = biomes[idx];
    if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
    if (walkGrid[idx] !== 1) return false;
    if (inSpawnZone(tx, tz)) return false;
    return spawnDist(tx, tz) >= minSpawn;
  };
  const breathingRoom = (tx: number, tz: number): boolean => {
    let open = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const idx = (tz + dz) * n + (tx + dx);
        if (walkGrid[idx] === 1 && !reserved[idx] && !siteTile[idx]) open++;
      }
    }
    return open >= 4;
  };
  /** Mirrors `canPlaceOnSurface(..., 'land')` for a tall prop, plus the district rule and the link lane clearance. */
  const landOk = (
    tx: number,
    tz: number,
    minSpawn: number,
    allowDistrict: boolean,
    allowNearBridge: boolean
  ): boolean => {
    if (!baseOk(tx, tz, minSpawn)) return false;
    const idx = tz * n + tx;
    if (!allowDistrict && districtIndex[idx] >= 0) return false;
    if (landKeepout[idx] || (laneStrict && laneCore[idx])) return false;
    if (!allowNearBridge && nearBridge(tx, tz)) return false;
    return breathingRoom(tx, tz);
  };
  const nearestOfType = (type: UtilityPlanSite['type'] | 'pipe', tx: number, tz: number, maxDist: number): number => {
    let best = -1;
    let bestD = maxDist;
    for (let i = 0; i < sites.length; i++) {
      const st = sites[i];
      const match =
        type === 'pipe' ? st.type === 'pipelineSegmentRun' || st.type === 'pipelineJunctionValve' : st.type === type;
      if (!match) continue;
      const d = Math.hypot(st.tx - tx, st.tz - tz);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const addSite = (site: UtilityPlanSite): number => {
    if (only) site.tap = true;
    sites.push(site);
    siteTile[site.tz * n + site.tx] = 1;
    return sites.length - 1;
  };
  /** Slide along and across the path around arc length `s` for the first site `ok` accepts. */
  const slide = (
    path: ReadonlyArray<readonly [number, number]>,
    cum: Float64Array,
    s: number,
    along: readonly number[],
    ok: (tx: number, tz: number) => boolean
  ): [number, number] | null => {
    const total = cum[cum.length - 1];
    for (let ai = 0; ai < along.length; ai++) {
      const sa = s + along[ai];
      if (sa < 0 || sa > total) continue;
      const p = pointAtArcLength(path, cum, sa);
      const q = pointAtArcLength(path, cum, Math.min(total, sa + 0.5));
      const r = pointAtArcLength(path, cum, Math.max(0, sa - 0.5));
      let nx = -(q[1] - r[1]);
      let nz = q[0] - r[0];
      const len = Math.hypot(nx, nz) || 1;
      nx /= len;
      nz /= len;
      for (let ci = 0; ci < SLIDE_ACROSS.length; ci++) {
        const tx = Math.round(p[0] + nx * SLIDE_ACROSS[ci]);
        const tz = Math.round(p[1] + nz * SLIDE_ACROSS[ci]);
        if (ok(tx, tz)) return [tx, tz];
      }
    }
    return null;
  };

  // 1. Power: a pylon at every bend and every PYLON_SPACING tiles, sliding along the link to land.
  const powerLinks = graph.links.filter((l) => l.cls === 'power' && l.path.length >= 2 && planned(l));
  for (let li = 0; li < powerLinks.length; li++) {
    const link = powerLinks[li];
    const cum = polylineCumulative(link.path);
    const samples = sampleArc(link.path, cum, PYLON_SPACING);
    const run: number[] = [];
    for (let si = 0; si < samples.length; si++) {
      const smp = samples[si];
      const p = pointAtArcLength(link.path, cum, smp.s);
      let idx = nearestOfType('utilityPowerPylon', p[0], p[1], PYLON_REUSE_DIST);
      if (idx < 0) {
        const at = pylonSearch(
          () =>
            slide(
              link.path,
              cum,
              smp.s,
              SLIDE_ALONG,
              (tx, tz) =>
                landOk(tx, tz, 16, false, false) && nearestOfType('utilityPowerPylon', tx, tz, PYLON_MIN_GAP) < 0
            ),
          isAt
        );
        if (at) idx = addSite({ type: 'utilityPowerPylon', tx: at[0], tz: at[1], yaw: smp.yaw });
      }
      if (idx >= 0 && run[run.length - 1] !== idx) run.push(idx);
    }
    let near = 0;
    const counted = new Set<number>();
    for (let k = 0; k < run.length && near < 2; k++) {
      if (counted.has(run[k])) continue;
      counted.add(run[k]);
      if (distanceToPath(sites[run[k]].tx, sites[run[k]].tz, link.path) <= PYLON_PATH_REACH) near++;
    }
    if (near < 2) fail(link);
    powerRuns.push(run);
  }

  // 2. Pipeline crossings: a pipeBridge beside each, with a pipe piece on both approaches.
  // Every pipeline (for the approach search); only the planned ones get crossings and a run.
  const allPipeLinks = graph.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
  const pipeLinks = allPipeLinks.filter(planned);
  const cums = new Map<number, Float64Array>();
  for (let i = 0; i < allPipeLinks.length; i++) cums.set(allPipeLinks[i].id, polylineCumulative(allPipeLinks[i].path));
  const hasBridgeNear = (tx: number, tz: number): boolean =>
    sites.some(
      (st) =>
        st.type === 'pipeBridge' &&
        (st.tx - tx) * (st.tx - tx) + (st.tz - tz) * (st.tz - tz) <= BRIDGE_AT_CROSSING * BRIDGE_AT_CROSSING
    );
  const crossings: PipelineCrossing[] = allCrossings.filter(
    (pc) => !only || only.has(graph.links[pc.linkId]) || !hasBridgeNear(pc.tx, pc.tz)
  );
  const nearCrossing = (tx: number, tz: number): boolean => {
    for (let i = 0; i < crossings.length; i++) {
      if (Math.hypot(tx - crossings[i].tx, tz - crossings[i].tz) < CROSSING_SPAN_CLEAR) return true;
    }
    return false;
  };
  const pipeOk = (tx: number, tz: number): boolean =>
    landOk(tx, tz, 17, false, false) && !nearCrossing(tx, tz) && nearestOfType('pipe', tx, tz, PIPE_MIN_GAP) < 0;
  // An approach piece may stand on a district lot beside the street the pipe bridge spans.
  const approachOk = (tx: number, tz: number): boolean =>
    landOk(tx, tz, 12, true, false) && nearestOfType('pipe', tx, tz, PIPE_MIN_GAP) < 0;
  /** A pipe piece within PIPE_APPROACH_OFFSET of `link` between arc lengths `lo` and `hi`. */
  const hasPieceBetween = (link: Link, cum: Float64Array, lo: number, hi: number): boolean => {
    for (let i = 0; i < sites.length; i++) {
      const st = sites[i];
      if (st.type !== 'pipelineSegmentRun' && st.type !== 'pipelineJunctionValve') continue;
      const proj = projectOntoPolyline(link.path, cum, st.tx, st.tz);
      if (proj.d <= PIPE_APPROACH_OFFSET && proj.s >= lo && proj.s <= hi) return true;
    }
    return false;
  };
  const placeApproach = (link: Link, cum: Float64Array, sb: number, dir: 1 | -1): boolean => {
    const lo = dir < 0 ? sb - PIPE_APPROACH_REACH : sb;
    const hi = dir < 0 ? sb : sb + PIPE_APPROACH_REACH;
    if (hasPieceBetween(link, cum, lo + 0.25, hi - 0.25)) return true;
    const total = cum[cum.length - 1];
    const fits = (tx: number, tz: number): boolean => {
      if (!approachOk(tx, tz)) return false;
      const proj = projectOntoPolyline(link.path, cum, tx, tz);
      return proj.d <= PIPE_APPROACH_OFFSET - 0.5 && proj.s >= lo + 0.5 && proj.s <= hi - 0.5;
    };
    const yawAt = (s: number): number => {
      const p = pointAtArcLength(link.path, cum, Math.min(total, s + 0.5));
      const r = pointAtArcLength(link.path, cum, Math.max(0, s - 0.5));
      return Math.atan2(p[0] - r[0], p[1] - r[1]) + Math.PI * 0.5;
    };
    for (let d = 3; d <= PIPE_APPROACH_REACH - 1; d++) {
      const s = sb + dir * d;
      if (s < 0 || s > total) break;
      const at = slide(link.path, cum, s, [0], fits);
      if (at) {
        addSite({ type: 'pipelineSegmentRun', tx: at[0], tz: at[1], yaw: yawAt(s) });
        return true;
      }
    }
    // A crossing close to the link end: the piece may stand just past the end, where it still
    // projects onto the path between the bridge and the end.
    const end = dir > 0 ? link.path[link.path.length - 1] : link.path[0];
    for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
      const tx = Math.round(end[0]) + OFFSETS_R3[oi][0];
      const tz = Math.round(end[1]) + OFFSETS_R3[oi][1];
      if (fits(tx, tz)) {
        addSite({ type: 'pipelineSegmentRun', tx, tz, yaw: yawAt(dir > 0 ? total : 0) });
        return true;
      }
    }
    return false;
  };
  for (let ci = 0; ci < crossings.length; ci++) {
    const pc = crossings[ci];
    const at = pipeSearch(() => {
      for (let oi = 0; oi < OFFSETS_R5.length; oi++) {
        const tx = pc.tx + OFFSETS_R5[oi][0];
        const tz = pc.tz + OFFSETS_R5[oi][1];
        // Mirrors the old search: a bank tile beside water, or a land tile beside the road.
        const ok = pc.kind === 'water' ? baseOk(tx, tz, 16) : landOk(tx, tz, 16, true, true);
        if (!ok || (laneStrict && laneCore[tz * n + tx])) continue;
        if (nearestOfType('pipeBridge', tx, tz, PIPE_BRIDGE_MIN_GAP) >= 0) continue;
        return [tx, tz] as [number, number];
      }
      return null;
    });
    const bridge = at ? addSite({ type: 'pipeBridge', tx: at[0], tz: at[1], yaw: pc.yaw }) : -1;
    if (bridge < 0) {
      fail(graph.links[pc.linkId]);
      continue;
    }
    // The audit reads the approaches along the pipeline nearest the bridge.
    const b = sites[bridge];
    let best: Link | null = null;
    let bestD = PIPE_BRIDGE_SITE_REACH;
    for (let li = 0; li < allPipeLinks.length; li++) {
      const d = distanceToPath(b.tx, b.tz, allPipeLinks[li].path);
      if (d <= bestD) {
        bestD = d;
        best = allPipeLinks[li];
      }
    }
    if (!best) {
      fail(graph.links[pc.linkId]);
      continue;
    }
    const cum = cums.get(best.id) as Float64Array;
    const sb = projectOntoPolyline(best.path, cum, b.tx, b.tz).s;
    const before = pipeSearch(() => placeApproach(best, cum, sb, -1));
    const after = pipeSearch(() => placeApproach(best, cum, sb, 1));
    if (!before || !after) fail(best);
  }

  // 3. Pipe run: a piece at every bend and every PIPE_SPACING tiles, sliding along the link.
  for (let li = 0; li < pipeLinks.length; li++) {
    const link = pipeLinks[li];
    const cum = cums.get(link.id) as Float64Array;
    const samples = sampleArc(link.path, cum, PIPE_SPACING);
    let considered = 0;
    let covered = 0;
    for (let si = 0; si < samples.length; si++) {
      const smp = samples[si];
      const p = pointAtArcLength(link.path, cum, smp.s);
      if (nearCrossing(Math.round(p[0]), Math.round(p[1]))) continue;
      considered++;
      if (nearestOfType('pipe', p[0], p[1], PIPE_MIN_GAP) >= 0) {
        covered++;
        continue;
      }
      const valve = smp.isBend && si % 2 === 1 && nearestOfType('pipelineJunctionValve', p[0], p[1], VALVE_MIN_GAP) < 0;
      const at = pipeSearch(() => slide(link.path, cum, smp.s, SLIDE_ALONG.slice(0, 7), pipeOk));
      if (!at) continue;
      addSite({
        type: valve ? 'pipelineJunctionValve' : 'pipelineSegmentRun',
        tx: at[0],
        tz: at[1],
        yaw: valve ? smp.yaw : smp.yaw + Math.PI * 0.5,
      });
      covered++;
    }
    if (considered > 0 && covered < considered * PIPE_RUN_MIN_COVERAGE) fail(link);
  }

  return { plan: { sites, powerRuns }, failing };
}

/** Fine cells a pipeline reroute may expand, per link. */
export const PIPELINE_REROUTE_MAX_EXPANSIONS = 40000;

/**
 * Step cost multipliers for a pipeline reroute: dressable land is cheapest, a road or water tile is
 * expensive enough that the route crosses one only where it must, and squarely.
 */
function buildRerouteCost(map: GameMapLike, masks: PlanMasks): Uint8Array {
  const { reserved, landKeepout, districtIndex, inSpawnZone, spawnDist, nearBridge } = masks;
  const n = map.size || DEFAULT_GRID_SIZE;
  const { biomes, walkGrid } = map;
  const cost = new Uint8Array(n * n);
  for (let tz = 0; tz < n; tz++) {
    for (let tx = 0; tx < n; tx++) {
      const idx = tz * n + tx;
      if (tx < 3 || tz < 3 || tx >= n - 3 || tz >= n - 3) continue; // 0 = impassable
      const b = biomes[idx];
      if (inSpawnZone(tx, tz)) {
        cost[idx] = 80;
      } else if (b === BIOME.WATER || b === BIOME.SEEP) {
        cost[idx] = 40;
      } else if (b === BIOME.ASPHALT || b === BIOME.CONCRETE || b === BIOME.RAMP || b === BIOME.FORD) {
        cost[idx] = 30;
      } else if ((b !== BIOME.DIRT && b !== BIOME.MARSH) || walkGrid[idx] !== 1) {
        cost[idx] = 80;
      } else if (
        reserved[idx] ||
        landKeepout[idx] ||
        districtIndex[idx] >= 0 ||
        spawnDist(tx, tz) < 17 ||
        nearBridge(tx, tz)
      ) {
        cost[idx] = 3;
      } else {
        cost[idx] = 1;
      }
    }
  }
  return cost;
}

/**
 * Reroute a pipeline between its two (already trimmed) ends over the cheapest fine-grid path under
 * `stepCost`, keeping both ends so they stay within reach of their places. Integer costs, ties broken
 * on cell index. Returns false when the goal is not reached within the expansion cap.
 */
function reroutePipeline(map: GameMapLike, link: Link, stepCost: Uint8Array, counter: { expansions: number }): boolean {
  const n = map.size || DEFAULT_GRID_SIZE;
  const N = n * n;
  const clampT = (v: number): number => (v < 3 ? 3 : v > n - 4 ? n - 4 : v);
  const s0 = link.path[0];
  const s1 = link.path[link.path.length - 1];
  const sx = clampT(Math.round(s0[0]));
  const sz = clampT(Math.round(s0[1]));
  const gx = clampT(Math.round(s1[0]));
  const gz = clampT(Math.round(s1[1]));
  const start = sz * n + sx;
  const goal = gz * n + gx;
  const g = new Int32Array(N).fill(-1);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heur = (idx: number): number => {
    const dx = Math.abs((idx % n) - gx);
    const dz = Math.abs(Math.floor(idx / n) - gz);
    return 10 * Math.max(dx, dz) + 4 * Math.min(dx, dz);
  };
  const heap = new KeyHeap();
  g[start] = 0;
  heap.push(heur(start) * N + start);
  let expansions = 0;
  let found = false;
  while (heap.size > 0 && expansions < PIPELINE_REROUTE_MAX_EXPANSIONS) {
    const key = heap.pop();
    const cur = key % N;
    if (closed[cur]) continue;
    closed[cur] = 1;
    expansions++;
    if (cur === goal) {
      found = true;
      break;
    }
    const cx = cur % n;
    const cz = (cur - cx) / n;
    for (let k = 0; k < 8; k++) {
      const dx = k < 4 ? (k === 0 ? 1 : k === 1 ? -1 : 0) : k === 4 || k === 5 ? 1 : -1;
      const dz = k < 4 ? (k === 2 ? 1 : k === 3 ? -1 : 0) : k === 4 || k === 6 ? 1 : -1;
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const nIdx = nz * n + nx;
      const c = stepCost[nIdx];
      if (c === 0 || closed[nIdx]) continue;
      const tentative = g[cur] + (dx !== 0 && dz !== 0 ? 14 : 10) * c;
      if (g[nIdx] >= 0 && tentative >= g[nIdx]) continue;
      g[nIdx] = tentative;
      came[nIdx] = cur;
      heap.push((tentative + heur(nIdx)) * N + nIdx);
    }
  }
  counter.expansions += expansions;
  if (!found) return false;
  const cells: Array<[number, number]> = [];
  for (let c = goal; c >= 0; c = came[c]) cells.push([c % n, Math.floor(c / n)]);
  cells.reverse();
  // Keep the turns only.
  const path: Array<[number, number]> = [[s0[0], s0[1]]];
  for (let i = 1; i < cells.length - 1; i++) {
    const [px, pz] = cells[i - 1];
    const [cx, cz] = cells[i];
    const [qx, qz] = cells[i + 1];
    if (cx - px !== qx - cx || cz - pz !== qz - cz) path.push([cx, cz]);
  }
  path.push([s1[0], s1[1]]);
  if (path.length < 2) return false;
  link.path = path;
  return true;
}

/**
 * Plan utility dressing, reroute each pipeline that cannot be dressed once, and drop the utility
 * links that still cannot be dressed. Links in `options.noReroute` (scene taps) are dropped rather than
 * rerouted: a tap that cannot be dressed leaves its site unfed, and the site is shown abandoned. Stores the plan on `map.utilityPlan` for the prop stage and
 * returns the fine cells the reroutes expanded.
 */
export function planUtilityDressing(
  map: GameMapLike,
  usedTiles: ReadonlySet<number>,
  options: { noReroute?: ReadonlySet<Link>; only?: ReadonlySet<Link>; refit?: ReadonlySet<Link> } = {}
): { expansions: number } {
  const counter = { expansions: 0 };
  const graph = map.worldGraph;
  if (!graph) return counter;
  const districts = map.urbanDistricts || [];
  const radii = districtRadiusByPlaceId(graph, districts);

  // Utility lines end at the zone edge, and a utility link never repeats another link's path.
  const drop = new Set<number>();
  const seen = new Set<string>();
  const only = options.only;
  // With `only`, the other links keep their plan (`map.utilityPlan`) and are not trimmed or dropped here.
  const base = only ? map.utilityPlan : undefined;
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if ((link.cls !== 'power' && link.cls !== 'pipeline') || (only && !only.has(link))) {
      seen.add(linkPathKey(link.path));
      continue;
    }
    const from = getPlaceById(graph, link.from);
    const to = getPlaceById(graph, link.to);
    if (!from || !to || !trimUtilityLinkEnds(link, from, to, radii)) {
      drop.add(link.id);
      continue;
    }
    const key = linkPathKey(link.path);
    if (seen.has(key)) drop.add(link.id);
    else seen.add(key);
  }
  if (drop.size > 0) dropLinks(map, drop);

  const masks = buildPlanMasks(map, usedTiles, Boolean(options.only));
  let stepCost: Uint8Array | null = null;
  const rerouted = new Set<Link>();
  // Each round reroutes or drops at least one link, and a link is rerouted at most once, so the loop
  // ends within twice the number of links.
  const maxRounds = graph.links.length * 2 + 1;
  let attempt = attemptPlan(map, masks, only, base, options.refit);
  for (let round = 0; round < maxRounds && attempt.failing.size > 0; round++) {
    const dropNow = new Set<number>();
    for (const id of attempt.failing) {
      const link = graph.links[id];
      if (link.cls === 'pipeline' && !rerouted.has(link) && !options.noReroute?.has(link)) {
        rerouted.add(link);
        stepCost ??= buildRerouteCost(map, masks);
        const before = link.path;
        if (reroutePipeline(map, link, stepCost, counter)) {
          const key = linkPathKey(link.path);
          if (graph.links.some((other) => other !== link && linkPathKey(other.path) === key)) link.path = before;
          continue;
        }
      }
      dropNow.add(id);
    }
    if (dropNow.size > 0) dropLinks(map, dropNow);
    attempt = attemptPlan(map, masks, only, base, options.refit);
  }
  map.utilityPlan = attempt.plan;
  return counter;
}
