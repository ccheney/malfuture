/**
 * Role-aware building placement search and pending-footprint reservation helpers
 * for WebMCP (`src/net/webmcp/placementHelpers.ts`).
 *
 * Uses the simulation's exact `canPlaceBuilding` checks plus short-lived client-side
 * reservations and strictly FoW-safe base/resource/threat scoring so `autoPlaceNearBase`
 * produces readable, corridor-spaced bases with perimeter defenses instead of solid bricks.
 */

import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS } from '../../game/config.js';
import type { WebMcpSimLike } from '../webmcp.js';

export type PlacementZone = 'auto' | 'frontline' | 'backline' | 'perimeter' | 'resource' | 'expansion';

export const PLACEMENT_ZONES: readonly PlacementZone[] = Object.freeze([
  'auto',
  'frontline',
  'backline',
  'perimeter',
  'resource',
  'expansion',
]);

export interface PendingPlacementFootprint {
  tx: number;
  tz: number;
  w: number;
  h: number;
  hasExitApron: boolean;
  expiresAt: number;
  type: string;
}

export interface PlacementCandidate {
  tx: number;
  tz: number;
  x: number;
  z: number;
  distTiles: number;
  score?: number;
}

export const PENDING_PLACEMENT_TTL_MS = 4_000;
export const DEFAULT_PLACEMENT_MAX_RADIUS = 24;
export const MAX_PLACEMENT_RADIUS = 32;
export const MAX_PLACEMENT_RESULTS = 8;

const DEFENSE_TYPES = new Set([
  'turret',
  'sam',
  'aa_turret',
  'artillery',
  'hive',
  'emptower',
  'obelisk',
  'tesla_coil',
  'flak_cannon',
]);
const AMBUSH_TYPES = new Set(['sleeper']);
const PYLON_TYPES = new Set(['relay_pylon']);
const PRODUCTION_TYPES = new Set(['droidbay', 'factory', 'helipad', 'airfield']);
const BACKLINE_TYPES = new Set([
  'power',
  'silo',
  'alloysilo',
  'radar',
  'tech',
  'launchpad',
  'superweapon',
  'wonder',
  'repairbay',
  'aegis_dome',
]);

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

export function footprintsConflict(
  ax: number,
  az: number,
  aw: number,
  ah: number,
  aExit: boolean,
  bx: number,
  bz: number,
  bw: number,
  bh: number,
  bExit: boolean
): boolean {
  const aMaxZ = az + ah + (aExit ? 1 : 0);
  const bMaxZ = bz + bh + (bExit ? 1 : 0);
  return ax < bx + bw && ax + aw > bx && az < bMaxZ && aMaxZ > bz;
}

export interface PlacementSearchOptions {
  near?: { x?: number; z?: number; tx?: number; tz?: number } | null;
  reserved?: readonly PendingPlacementFootprint[];
  maxRadius?: number;
  zone?: PlacementZone;
}

export function resolveBuildingExitApron(sim: WebMcpSimLike, type: string): boolean {
  const def = BUILDINGS[type];
  return typeof (sim as { hasExitApron?: (t: string) => boolean }).hasExitApron === 'function'
    ? Boolean((sim as { hasExitApron: (t: string) => boolean }).hasExitApron(type))
    : Boolean(def?.trains || type === 'refinery' || type === 'extractor' || type === 'smelter');
}

interface SimpleFootprint {
  tx: number;
  tz: number;
  w: number;
  h: number;
  type: string;
}

export function resolveFogForTeam(sim: WebMcpSimLike, team: number) {
  return (
    (typeof sim.getTeamFog === 'function' ? sim.getTeamFog(team) : null) ||
    (Array.isArray(sim.teamFogs) ? sim.teamFogs[team] : null) ||
    sim.fog ||
    null
  );
}

function isTileExploredSafe(sim: WebMcpSimLike, team: number, tx: number, tz: number): boolean {
  const fog = resolveFogForTeam(sim, team);
  if (!fog) return true;
  if (typeof fog.isExplored === 'function') return Boolean(fog.isExplored(tx, tz));
  if (typeof fog.isVisible === 'function') return Boolean(fog.isVisible(tx, tz));
  return true;
}

function isWorldVisibleSafe(sim: WebMcpSimLike, team: number, wx: number, wz: number): boolean {
  const fog = resolveFogForTeam(sim, team);
  if (!fog) return true;
  if (typeof fog.isWorldVisible === 'function') return Boolean(fog.isWorldVisible(wx, wz));
  if (typeof fog.isVisible === 'function')
    return Boolean(fog.isVisible(Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE)));
  return true;
}

function isWorldExploredSafe(sim: WebMcpSimLike, team: number, wx: number, wz: number): boolean {
  const fog = resolveFogForTeam(sim, team);
  if (!fog) return true;
  if (typeof fog.isWorldExplored === 'function') return Boolean(fog.isWorldExplored(wx, wz));
  return isTileExploredSafe(sim, team, Math.floor(wx / TILE_SIZE), Math.floor(wz / TILE_SIZE));
}

function hasOneTileClearance(
  tx: number,
  tz: number,
  w: number,
  h: number,
  existing: readonly SimpleFootprint[]
): boolean {
  for (let i = 0; i < existing.length; i++) {
    const b = existing[i];
    if (b.type === 'wall' || b.type === 'wallgate' || b.type === 'wallturret') continue;
    // Overlap when expanded by 1 tile on every side means flush adjacency (0-tile corridor)
    if (tx - 1 < b.tx + b.w && tx + w + 1 > b.tx && tz - 1 < b.tz + b.h && tz + h + 1 > b.tz) {
      return false;
    }
  }
  return true;
}

function wouldCreateWall2x2(wallSet: ReadonlySet<number>, tx: number, tz: number, mapSize: number): boolean {
  const has = (x: number, z: number) =>
    (x === tx && z === tz) || (x >= 0 && z >= 0 && x < mapSize && z < mapSize && wallSet.has(z * mapSize + x));
  const corners = [
    [tx - 1, tz - 1],
    [tx, tz - 1],
    [tx - 1, tz],
    [tx, tz],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [cx, cz] = corners[i];
    if (has(cx, cz) && has(cx + 1, cz) && has(cx, cz + 1) && has(cx + 1, cz + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Prevents placing a wall tile that would turn any existing orthogonal wall neighbor
 * into a 3-way T-junction or 4-way cross, keeping perimeter walls strictly 1-tile crisp.
 */
function wouldCreateWallTJunction(wallSet: ReadonlySet<number>, tx: number, tz: number, mapSize: number): boolean {
  const dirs = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  const hasWall = (x: number, z: number) =>
    x >= 0 && z >= 0 && x < mapSize && z < mapSize && wallSet.has(z * mapSize + x);
  for (let i = 0; i < dirs.length; i++) {
    const nx = tx + dirs[i][0];
    const nz = tz + dirs[i][1];
    if (!hasWall(nx, nz)) continue;
    let deg = 0;
    for (let j = 0; j < dirs.length; j++) {
      if (hasWall(nx + dirs[j][0], nz + dirs[j][1])) deg++;
    }
    if (deg >= 2) return true;
  }
  return false;
}

function getExploredGeoVentTiles(sim: WebMcpSimLike, team: number): Array<{ tx: number; tz: number }> {
  const vents = Array.isArray(sim.map?.geoVents) ? sim.map.geoVents : [];
  const out: Array<{ tx: number; tz: number }> = [];
  for (let i = 0; i < vents.length; i++) {
    const v = vents[i] as { tx?: number; tz?: number; x?: number; z?: number };
    const tx = typeof v.tx === 'number' ? Math.floor(v.tx) : Math.floor((Number(v.x) || 0) / TILE_SIZE);
    const tz = typeof v.tz === 'number' ? Math.floor(v.tz) : Math.floor((Number(v.z) || 0) / TILE_SIZE);
    if (isTileExploredSafe(sim, team, tx, tz)) out.push({ tx, tz });
  }
  return out;
}

function computeDefenseCrowdPenalty(
  cx: number,
  cz: number,
  ownDefenses: ReadonlyArray<{ tx: number; tz: number }>,
  tightDist: number,
  tightPenalty: number,
  softDist = 0,
  softPenalty = 0
): number {
  let penalty = 0;
  for (let i = 0; i < ownDefenses.length; i++) {
    const d = Math.hypot(cx - ownDefenses[i].tx, cz - ownDefenses[i].tz);
    if (d < tightDist) penalty += tightPenalty;
    else if (softDist > 0 && d < softDist) penalty += softPenalty;
  }
  return penalty;
}

export interface GeoVentReachSummary {
  inReachGeoVents: number;
  outOfReachGeoVents: number;
  nearestOutOfReachGeoVent: { tx: number; tz: number; distTiles: number } | null;
}

/**
 * Strictly FoW-safe summary of explored untapped geothermal vents inside vs outside
 * the team's current build influence (used by `relay_pylon` placement and `get_decision_options`).
 */
export function inspectGeoVentReach(sim: WebMcpSimLike | null | undefined, team: number): GeoVentReachSummary {
  const empty: GeoVentReachSummary = { inReachGeoVents: 0, outOfReachGeoVents: 0, nearestOutOfReachGeoVent: null };
  if (!sim || typeof sim.canPlaceBuilding !== 'function') return empty;
  const exploredVents = getExploredGeoVentTiles(sim, team);
  if (exploredVents.length === 0) return empty;

  const ownBuildings = (sim.buildings || []).filter((b) => b && b.team === team && b.hp > 0);
  const yard = ownBuildings.find((b) => b.type === 'yard') || ownBuildings[0] || null;
  const homeTx = yard ? Math.floor((yard.tx ?? yard.x / TILE_SIZE) + (yard.w ?? 3) * 0.5) : 0;
  const homeTz = yard ? Math.floor((yard.tz ?? yard.z / TILE_SIZE) + (yard.h ?? 3) * 0.5) : 0;
  const isInInfluence = (
    sim as { isInBuildInfluence?: (t: number, tx: number, tz: number, w?: number, h?: number) => boolean }
  ).isInBuildInfluence;

  let inReachGeoVents = 0;
  let outOfReachGeoVents = 0;
  let nearestOut: { tx: number; tz: number; distTiles: number } | null = null;

  for (let i = 0; i < exploredVents.length; i++) {
    const { tx: vtx, tz: vtz } = exploredVents[i];

    // Skip if a visible or own structure already sits on this vent
    const occupied = (sim.buildings || []).some((b) => {
      if (!b || b.hp <= 0) return false;
      if (b.team !== team && !isWorldVisibleSafe(sim, team, b.x, b.z)) return false;
      const btx = Math.floor(b.tx ?? b.x / TILE_SIZE);
      const btz = Math.floor(b.tz ?? b.z / TILE_SIZE);
      return Math.abs(btx - vtx) <= 1 && Math.abs(btz - vtz) <= 1;
    });
    if (occupied) continue;

    if (sim.canPlaceBuilding(team, 'geotap', vtx, vtz)) {
      inReachGeoVents += 1;
      continue;
    }

    const inInf =
      typeof isInInfluence === 'function'
        ? Boolean(isInInfluence.call(sim, team, vtx, vtz, 2, 2))
        : Math.hypot(vtx - homeTx, vtz - homeTz) <= 21;
    if (!inInf) {
      outOfReachGeoVents += 1;
      const distTiles = round1(Math.hypot(vtx - homeTx, vtz - homeTz));
      if (!nearestOut || distTiles < nearestOut.distTiles) {
        nearestOut = { tx: vtx, tz: vtz, distTiles };
      }
    }
  }

  return { inReachGeoVents, outOfReachGeoVents, nearestOutOfReachGeoVent: nearestOut };
}

function footprintHasCrystals(sim: WebMcpSimLike, tx: number, tz: number, w: number, h: number): boolean {
  const crystals = (sim as { crystals?: { amount?: Float32Array | Uint8Array; size?: number } }).crystals;
  const arr = crystals?.amount;
  if (!arr || typeof arr.length !== 'number') return false;
  const size = crystals?.size || sim.map?.size || sim.map?.width || MAP_SIZE;
  for (let dz = 0; dz < h; dz++) {
    for (let dx = 0; dx < w; dx++) {
      const gx = tx + dx;
      const gz = tz + dz;
      if (gx < 0 || gz < 0 || gx >= size || gz >= size) continue;
      if (arr[gz * size + gx] > 0) return true;
    }
  }
  return false;
}

function findNearestCrystalTile(
  sim: WebMcpSimLike,
  team: number,
  homeTx: number,
  homeTz: number,
  maxDist: number
): { tx: number; tz: number } | null {
  const crystals = (sim as { crystals?: { amount?: Float32Array | Uint8Array; size?: number } }).crystals;
  const arr = crystals?.amount;
  if (!arr || typeof arr.length !== 'number') return null;
  const size = crystals?.size || sim.map?.size || sim.map?.width || MAP_SIZE;
  let best: { tx: number; tz: number } | null = null;
  let bestD = Infinity;
  const minX = Math.max(0, homeTx - maxDist);
  const maxX = Math.min(size - 1, homeTx + maxDist);
  const minZ = Math.max(0, homeTz - maxDist);
  const maxZ = Math.min(size - 1, homeTz + maxDist);
  for (let gz = minZ; gz <= maxZ; gz += 2) {
    for (let gx = minX; gx <= maxX; gx += 2) {
      if (arr[gz * size + gx] <= 0) continue;
      if (!isTileExploredSafe(sim, team, gx, gz)) continue;
      const d = Math.hypot(gx - homeTx, gz - homeTz);
      if (d < bestD) {
        bestD = d;
        best = { tx: gx, tz: gz };
      }
    }
  }
  return best;
}

function findNearestScrapTile(
  sim: WebMcpSimLike,
  team: number,
  homeTx: number,
  homeTz: number
): { tx: number; tz: number } | null {
  const fields = (
    sim as {
      scrapFields?: Array<{ x?: number; z?: number; tx?: number; tz?: number; amount?: number; remaining?: number }>;
    }
  ).scrapFields;
  if (!Array.isArray(fields) || fields.length === 0) return null;
  let best: { tx: number; tz: number } | null = null;
  let bestD = Infinity;
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    const rem = f.remaining ?? f.amount ?? 1;
    if (rem <= 0) continue;
    const wx = typeof f.x === 'number' ? f.x : (f.tx ?? 0) * TILE_SIZE;
    const wz = typeof f.z === 'number' ? f.z : (f.tz ?? 0) * TILE_SIZE;
    if (!isWorldExploredSafe(sim, team, wx, wz)) continue;
    const tx = Math.floor(wx / TILE_SIZE);
    const tz = Math.floor(wz / TILE_SIZE);
    const d = Math.hypot(tx - homeTx, tz - homeTz);
    if (d < bestD) {
      bestD = d;
      best = { tx, tz };
    }
  }
  return best;
}

function computeForwardVector(
  sim: WebMcpSimLike,
  team: number,
  homeTx: number,
  homeTz: number,
  mapSize: number
): { dirX: number; dirZ: number } {
  // Aim toward nearest currently visible enemy structure/unit (strictly FoW-filtered),
  // falling back to the map center when no enemies are visible yet.
  let targetTx = mapSize * 0.5;
  let targetTz = mapSize * 0.5;
  let bestEnemyDist = Infinity;
  const isEnemy = (other: number) =>
    other !== team && (typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(team, other) : true);

  for (const b of sim.buildings || []) {
    if (!b || b.hp <= 0 || !isEnemy(b.team)) continue;
    if (!isWorldVisibleSafe(sim, team, b.x, b.z)) continue;
    const tx = b.tx ?? Math.floor(b.x / TILE_SIZE);
    const tz = b.tz ?? Math.floor(b.z / TILE_SIZE);
    const d = Math.hypot(tx - homeTx, tz - homeTz);
    if (d < bestEnemyDist) {
      bestEnemyDist = d;
      targetTx = tx;
      targetTz = tz;
    }
  }
  if (!Number.isFinite(bestEnemyDist)) {
    for (const u of sim.units || []) {
      if (!u || u.hp <= 0 || !isEnemy(u.team)) continue;
      if (!isWorldVisibleSafe(sim, team, u.x, u.z)) continue;
      const tx = Math.floor(u.x / TILE_SIZE);
      const tz = Math.floor(u.z / TILE_SIZE);
      const d = Math.hypot(tx - homeTx, tz - homeTz);
      if (d < bestEnemyDist) {
        bestEnemyDist = d;
        targetTx = tx;
        targetTz = tz;
      }
    }
  }

  const vx = targetTx - homeTx;
  const vz = targetTz - homeTz;
  const len = Math.hypot(vx, vz);
  if (len > 0.5) return { dirX: vx / len, dirZ: vz / len };
  return { dirX: Math.SQRT1_2, dirZ: Math.SQRT1_2 };
}

/**
 * Finds up to `maxResults` valid building tiles near `near` (world `{ x, z }` or tile `{ tx, tz }`)
 * or near the team's Construction Yard when `near` is omitted, scored for readable corridor spacing
 * and role-appropriate base zoning.
 */
export function findValidBuildingPlacements(
  sim: WebMcpSimLike | null | undefined,
  team: number,
  type: string,
  opts: PlacementSearchOptions & { maxResults?: number } = {}
): PlacementCandidate[] {
  if (!sim || typeof sim.canPlaceBuilding !== 'function') return [];
  const def = BUILDINGS[type];
  const w = def?.w ?? 2;
  const h = def?.h ?? 2;
  const hasExitApron = resolveBuildingExitApron(sim, type);
  const mapSize = sim.map?.size || sim.map?.width || MAP_SIZE;
  const zone: PlacementZone = opts.zone || 'auto';

  const ownBuildings = (sim.buildings || []).filter((b) => b && b.team === team && b.hp > 0);
  const yard = ownBuildings.find((b) => b.type === 'yard') || ownBuildings[0] || null;

  let baseTx: number | null = null;
  let baseTz: number | null = null;
  const near = opts.near;
  const hasExplicitNear = Boolean(near && typeof near === 'object');
  if (near && typeof near === 'object') {
    if (
      typeof near.tx === 'number' &&
      Number.isFinite(near.tx) &&
      typeof near.tz === 'number' &&
      Number.isFinite(near.tz)
    ) {
      baseTx = Math.floor(near.tx);
      baseTz = Math.floor(near.tz);
    } else if (
      typeof near.x === 'number' &&
      Number.isFinite(near.x) &&
      typeof near.z === 'number' &&
      Number.isFinite(near.z)
    ) {
      baseTx = Math.floor(near.x / TILE_SIZE);
      baseTz = Math.floor(near.z / TILE_SIZE);
    }
  }
  if (baseTx === null || baseTz === null) {
    if (!yard) return [];
    baseTx = Math.floor(yard.tx ?? yard.x / TILE_SIZE);
    baseTz = Math.floor(yard.tz ?? yard.z / TILE_SIZE);
  }

  const homeTx = yard ? Math.floor((yard.tx ?? yard.x / TILE_SIZE) + (yard.w ?? 3) * 0.5) : baseTx;
  const homeTz = yard ? Math.floor((yard.tz ?? yard.z / TILE_SIZE) + (yard.h ?? 3) * 0.5) : baseTz;

  const reserved = opts.reserved || [];
  const collidesReserved = (tx: number, tz: number): boolean => {
    for (let i = 0; i < reserved.length; i++) {
      const r = reserved[i];
      if (footprintsConflict(tx, tz, w, h, hasExitApron, r.tx, r.tz, r.w, r.h, r.hasExitApron)) {
        return true;
      }
    }
    return false;
  };

  const maxResults = clamp(
    Math.floor(typeof opts.maxResults === 'number' && Number.isFinite(opts.maxResults) ? opts.maxResults : 1),
    1,
    MAX_PLACEMENT_RESULTS
  );

  // 1. Geothermal Tap snaps strictly to explored untapped geoVents
  if (def?.requiresGeovent || type === 'geotap') {
    const exploredVents = getExploredGeoVentTiles(sim, team);
    const ventHits: PlacementCandidate[] = [];
    for (let i = 0; i < exploredVents.length; i++) {
      const { tx: vtx, tz: vtz } = exploredVents[i];
      if (collidesReserved(vtx, vtz)) continue;
      if (!sim.canPlaceBuilding(team, type, vtx, vtz)) continue;
      const d = Math.hypot(vtx - baseTx, vtz - baseTz);
      ventHits.push({
        tx: vtx,
        tz: vtz,
        x: round1((vtx + w * 0.5) * TILE_SIZE),
        z: round1((vtz + h * 0.5) * TILE_SIZE),
        distTiles: round1(d),
        score: round1(d),
      });
    }
    ventHits.sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
    return ventHits.slice(0, maxResults);
  }

  const existingFootprints: SimpleFootprint[] = [];
  const wallSet = new Set<number>();
  const ownWalls: Array<{ tx: number; tz: number }> = [];
  const ownDefenses: Array<{ tx: number; tz: number }> = [];
  const ownPowers: Array<{ tx: number; tz: number }> = [];
  const ownYards: Array<{ tx: number; tz: number }> = [];
  const ownPylons: Array<{ tx: number; tz: number }> = [];

  for (let i = 0; i < ownBuildings.length; i++) {
    const b = ownBuildings[i];
    const btx = Math.floor(b.tx ?? b.x / TILE_SIZE);
    const btz = Math.floor(b.tz ?? b.z / TILE_SIZE);
    const bDef = BUILDINGS[b.type];
    const bw = b.w ?? bDef?.w ?? 2;
    const bh = b.h ?? bDef?.h ?? 2;
    existingFootprints.push({ tx: btx, tz: btz, w: bw, h: bh, type: b.type });
    if (b.type === 'wall' || b.type === 'wallgate' || b.type === 'wallturret') {
      wallSet.add(btz * mapSize + btx);
      if (b.type === 'wall') ownWalls.push({ tx: btx, tz: btz });
    }
    if (DEFENSE_TYPES.has(b.type) || AMBUSH_TYPES.has(b.type) || b.type === 'wallturret') {
      ownDefenses.push({ tx: btx + bw * 0.5, tz: btz + bh * 0.5 });
    }
    if (b.type === 'power') {
      ownPowers.push({ tx: btx + bw * 0.5, tz: btz + bh * 0.5 });
    }
    if (b.type === 'yard') {
      ownYards.push({ tx: btx + bw * 0.5, tz: btz + bh * 0.5 });
    }
    if (PYLON_TYPES.has(b.type) || bDef?.isRelayPylon) {
      ownPylons.push({ tx: btx + bw * 0.5, tz: btz + bh * 0.5 });
    }
  }
  for (let i = 0; i < reserved.length; i++) {
    const r = reserved[i];
    existingFootprints.push({ tx: r.tx, tz: r.tz, w: r.w, h: r.h, type: r.type });
    if (r.type === 'wall' || r.type === 'wallgate' || r.type === 'wallturret') {
      wallSet.add(r.tz * mapSize + r.tx);
    }
    if (DEFENSE_TYPES.has(r.type) || AMBUSH_TYPES.has(r.type) || r.type === 'wallturret') {
      ownDefenses.push({ tx: r.tx + r.w * 0.5, tz: r.tz + r.h * 0.5 });
    }
    if (PYLON_TYPES.has(r.type)) {
      ownPylons.push({ tx: r.tx + r.w * 0.5, tz: r.tz + r.h * 0.5 });
    }
  }

  const { dirX, dirZ } = computeForwardVector(sim, team, homeTx, homeTz, mapSize);

  // 1b. Relay Pylons strictly extend build influence from the outer edge of existing hubs
  //     (never stacked inside the Yard's inner footprint or clustered next to another pylon).
  const isPylon = PYLON_TYPES.has(type) || Boolean(def?.isRelayPylon);
  if (isPylon && !hasExplicitNear) {
    const geoReach = inspectGeoVentReach(sim, team);
    const outVent = geoReach.nearestOutOfReachGeoVent;
    const isInInf = (
      sim as { isInBuildInfluence?: (t: number, tx: number, tz: number, w?: number, h?: number) => boolean }
    ).isInBuildInfluence;

    // Collect expansion anchors: Yard(s), completed Relay Pylons, and owned Salvage Relays
    const pylonAnchors: Array<{ tx: number; tz: number; r: number }> = [];
    for (let i = 0; i < ownYards.length; i++) {
      pylonAnchors.push({ tx: Math.floor(ownYards[i].tx), tz: Math.floor(ownYards[i].tz), r: 22 });
    }
    for (let i = 0; i < ownBuildings.length; i++) {
      const b = ownBuildings[i];
      if (!PYLON_TYPES.has(b.type) && !BUILDINGS[b.type]?.isRelayPylon) continue;
      if ((b.buildProgress ?? 1) < 1) continue;
      pylonAnchors.push({ tx: Math.floor(b.tx ?? b.x / TILE_SIZE), tz: Math.floor(b.tz ?? b.z / TILE_SIZE), r: 16 });
    }
    const salvageNodes = (
      sim as { salvageNodes?: Array<{ owner?: number; tx?: number; tz?: number; x?: number; z?: number }> }
    ).salvageNodes;
    const ownedRelays: Array<{ tx: number; tz: number }> = [];
    if (Array.isArray(salvageNodes)) {
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (!sn || sn.owner !== team) continue;
        const stx = typeof sn.tx === 'number' ? Math.floor(sn.tx) : Math.floor((Number(sn.x) || 0) / TILE_SIZE);
        const stz = typeof sn.tz === 'number' ? Math.floor(sn.tz) : Math.floor((Number(sn.z) || 0) / TILE_SIZE);
        ownedRelays.push({ tx: stx, tz: stz });
        pylonAnchors.push({ tx: stx, tz: stz, r: 10 });
      }
    }
    if (pylonAnchors.length === 0) {
      pylonAnchors.push({ tx: homeTx, tz: homeTz, r: 22 });
    }

    // Secondary expansion target if no out-of-reach GeoVent: explored crystal/scrap outside influence
    let expTarget: { tx: number; tz: number } | null = outVent ? { tx: outVent.tx, tz: outVent.tz } : null;
    if (!expTarget) {
      const farCrystal = findNearestCrystalTile(sim, team, homeTx, homeTz, 46);
      if (
        farCrystal &&
        (typeof isInInf === 'function'
          ? !isInInf.call(sim, team, farCrystal.tx, farCrystal.tz, 2, 2)
          : Math.hypot(farCrystal.tx - homeTx, farCrystal.tz - homeTz) > 21)
      ) {
        expTarget = farCrystal;
      }
    }

    const pylonSeen = new Set<string>();
    const pylonHits: PlacementCandidate[] = [];
    for (let ai = 0; ai < pylonAnchors.length; ai++) {
      const a = pylonAnchors[ai];
      const minRing = Math.max(8, a.r - 7);
      const maxRing = a.r;
      for (let r = minRing; r <= maxRing; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
            const tx = a.tx + dx;
            const tz = a.tz + dz;
            if (tx < 0 || tz < 0 || tx + w > mapSize || tz + h > mapSize) continue;
            const key = `${tx},${tz}`;
            if (pylonSeen.has(key)) continue;
            pylonSeen.add(key);

            const cx = tx + w * 0.5;
            const cz = tz + h * 0.5;
            // Hard spacing guarantees: NEVER inside the Yard's core base or clustered next to another pylon
            let tooClose = false;
            for (let yi = 0; yi < ownYards.length; yi++) {
              if (Math.hypot(cx - ownYards[yi].tx, cz - ownYards[yi].tz) < 15) {
                tooClose = true;
                break;
              }
            }
            if (tooClose) continue;
            for (let pi = 0; pi < ownPylons.length; pi++) {
              if (Math.hypot(cx - ownPylons[pi].tx, cz - ownPylons[pi].tz) < 12) {
                tooClose = true;
                break;
              }
            }
            if (tooClose) continue;
            for (let ri = 0; ri < ownedRelays.length; ri++) {
              if (Math.hypot(cx - ownedRelays[ri].tx, cz - ownedRelays[ri].tz) < 8) {
                tooClose = true;
                break;
              }
            }
            if (tooClose) continue;
            if (collidesReserved(tx, tz)) continue;
            if (!sim.canPlaceBuilding(team, type, tx, tz)) continue;

            const distHome = Math.hypot(cx - homeTx, cz - homeTz);
            const distAnchor = Math.hypot(dx, dz);
            const forwardDot = (cx - homeTx) * dirX + (cz - homeTz) * dirZ;
            const crystalPen = footprintHasCrystals(sim, tx, tz, w, h) ? 10 : 0;
            let score: number;
            if (expTarget) {
              score = Math.hypot(cx - expTarget.tx, cz - expTarget.tz) * 1.4 - distAnchor * 0.25 + crystalPen;
            } else {
              score = Math.abs(distAnchor - (a.r - 2)) * 1.6 - forwardDot * 0.65 + crystalPen;
            }
            pylonHits.push({
              tx,
              tz,
              x: round1(cx * TILE_SIZE),
              z: round1(cz * TILE_SIZE),
              distTiles: round1(distHome),
              score: round1(score),
            });
          }
        }
      }
    }
    if (pylonHits.length > 0) {
      pylonHits.sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || a.tx - b.tx || a.tz - b.tz);
      return pylonHits.slice(0, maxResults);
    }
    return [];
  }

  // 2. Wallturret: strongly prefer upgrading spaced existing perimeter walls in-place
  //    (Wallgate auto-placement is locked strictly to the 4 cardinal ring-11 road entrances below.)
  if (type === 'wallturret' && ownWalls.length > 0 && !hasExplicitNear) {
    const upgradeHits: PlacementCandidate[] = [];
    for (let i = 0; i < ownWalls.length; i++) {
      const wl = ownWalls[i];
      if (collidesReserved(wl.tx, wl.tz)) continue;
      if (!sim.canPlaceBuilding(team, type, wl.tx, wl.tz)) continue;
      // Avoid clustering gates or wall-turrets within 2.5 tiles of another gate/wallturret
      let tooClose = false;
      for (let j = 0; j < ownBuildings.length; j++) {
        const o = ownBuildings[j];
        if (
          (o.type === 'wallgate' || o.type === 'wallturret') &&
          Math.hypot((o.tx ?? 0) - wl.tx, (o.tz ?? 0) - wl.tz) < 2.5
        ) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const hasN = wl.tz > 0 && wallSet.has((wl.tz - 1) * mapSize + wl.tx);
      const hasS = wl.tz + 1 < mapSize && wallSet.has((wl.tz + 1) * mapSize + wl.tx);
      const hasW = wl.tx > 0 && wallSet.has(wl.tz * mapSize + wl.tx - 1);
      const hasE = wl.tx + 1 < mapSize && wallSet.has(wl.tz * mapSize + wl.tx + 1);
      const isCorner = (hasW || hasE) && (hasN || hasS);
      const forwardDot = (wl.tx - homeTx) * dirX + (wl.tz - homeTz) * dirZ;
      const score = -forwardDot * 0.9 - (isCorner ? 6 : 0);
      upgradeHits.push({
        tx: wl.tx,
        tz: wl.tz,
        x: round1((wl.tx + 0.5) * TILE_SIZE),
        z: round1((wl.tz + 0.5) * TILE_SIZE),
        distTiles: round1(Math.hypot(wl.tx - baseTx, wl.tz - baseTz)),
        score: round1(score),
      });
    }
    if (upgradeHits.length > 0) {
      upgradeHits.sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || a.tx - b.tx || a.tz - b.tz);
      return upgradeHits.slice(0, maxResults);
    }
  }

  const maxRadius = clamp(
    Math.floor(
      typeof opts.maxRadius === 'number' && Number.isFinite(opts.maxRadius)
        ? opts.maxRadius
        : DEFAULT_PLACEMENT_MAX_RADIUS
    ),
    1,
    MAX_PLACEMENT_RADIUS
  );

  // Resource anchors for refinery/extractor zoning
  const crystalAnchor =
    type === 'refinery' || zone === 'resource'
      ? findNearestCrystalTile(sim, team, homeTx, homeTz, maxRadius + 8)
      : null;
  const scrapAnchor =
    type === 'extractor' || type === 'smelter' ? findNearestScrapTile(sim, team, homeTx, homeTz) : null;

  const isWall = type === 'wall' || Boolean(def?.isWall);
  const isWallUpgrade = type === 'wallgate' || type === 'wallturret';
  const isAmbush = AMBUSH_TYPES.has(type);
  const isDefense = DEFENSE_TYPES.has(type) || zone === 'frontline';
  const isProduction = PRODUCTION_TYPES.has(type);
  const isBackline = BACKLINE_TYPES.has(type) || zone === 'backline';

  // Scan within maxRadius and rank by role-aware base layout score
  const scanRadius = Math.min(maxRadius, hasExplicitNear ? Math.min(maxRadius, 12) : Math.min(maxRadius, 18));
  const minR = hasExplicitNear ? 0 : 2;
  const scored: PlacementCandidate[] = [];
  const seen = new Set<string>();

  for (let r = minR; r <= scanRadius; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (tx < 0 || tz < 0 || tx + w > mapSize || tz + h > mapSize) continue;
        const key = `${tx},${tz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (collidesReserved(tx, tz)) continue;
        if (!sim.canPlaceBuilding(team, type, tx, tz)) continue;

        const cx = tx + w * 0.5;
        const cz = tz + h * 0.5;
        const distAnchor = Math.hypot(dx, dz);
        const distHome = Math.hypot(cx - homeTx, cz - homeTz);
        const forwardDot = (cx - homeTx) * dirX + (cz - homeTz) * dirZ;

        // Crisp 1-tile perimeter walls locked strictly to ring 11 (zero double rings, checkerboards, or T-junctions)
        if ((isWall || isWallUpgrade || zone === 'perimeter') && !hasExplicitNear) {
          const ringDist = Math.max(Math.abs(tx - homeTx), Math.abs(tz - homeTz));
          if (ringDist !== 11) continue;
          const isCardinalGateSlot =
            (Math.abs(tx - homeTx) <= 1 && Math.abs(tz - homeTz) === 11) ||
            (Math.abs(tz - homeTz) <= 1 && Math.abs(tx - homeTx) === 11);
          // Leave 2-3 tile cardinal road openings for harvesters/armies; wallgate seals ONLY those 4 cardinal entrances
          if (isWall && !isWallUpgrade && isCardinalGateSlot) continue;
          if (type === 'wallgate') {
            if (!isCardinalGateSlot) continue;
            let hasNearbyGate = false;
            for (let gi = 0; gi < ownBuildings.length; gi++) {
              const gb = ownBuildings[gi];
              if (gb.type === 'wallgate' && Math.hypot((gb.tx ?? 0) - tx, (gb.tz ?? 0) - tz) < 5) {
                hasNearbyGate = true;
                break;
              }
            }
            if (hasNearbyGate) continue;
          }
          const hasN = tz > 0 && wallSet.has((tz - 1) * mapSize + tx);
          const hasS = tz + 1 < mapSize && wallSet.has((tz + 1) * mapSize + tx);
          const hasW = tx > 0 && wallSet.has(tz * mapSize + tx - 1);
          const hasE = tx + 1 < mapSize && wallSet.has(tz * mapSize + tx + 1);
          const adj = (hasN ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0) + (hasE ? 1 : 0);
          if (
            adj >= 3 ||
            wouldCreateWall2x2(wallSet, tx, tz, mapSize) ||
            wouldCreateWallTJunction(wallSet, tx, tz, mapSize)
          ) {
            continue;
          }
          const adjBonus = adj === 1 ? -8.0 : adj === 2 ? -5.0 : 0;
          const gateBonus = type === 'wallgate' && isCardinalGateSlot ? -18.0 : 0;
          const score = gateBonus - forwardDot * 0.75 + adjBonus + (footprintHasCrystals(sim, tx, tz, w, h) ? 8 : 0);
          scored.push({
            tx,
            tz,
            x: round1(cx * TILE_SIZE),
            z: round1(cz * TILE_SIZE),
            distTiles: round1(distAnchor),
            score: round1(score),
          });
          continue;
        }

        let score = hasExplicitNear ? distAnchor : distHome;

        // Enforce 1-tile street corridors between non-wall buildings so bases never become solid bricks
        if (!isWall && !isWallUpgrade && !hasOneTileClearance(tx, tz, w, h, existingFootprints)) {
          score += 6.5;
        }

        // Avoid crushing Vitrix crystal tiles under buildings
        if (footprintHasCrystals(sim, tx, tz, w, h)) {
          score += 12.0;
        }

        if (!hasExplicitNear || zone !== 'auto') {
          if (zone === 'expansion') {
            score = Math.abs(distHome - 14) * 1.4 - forwardDot * 0.4 + (score - distHome);
          } else if (isAmbush) {
            // Concealed ambush bunkers sit forward on approach corridors (12-15 tiles out), spaced >= 4 tiles
            const crowdPenalty = computeDefenseCrowdPenalty(cx, cz, ownDefenses, 4.0, 14);
            score = Math.abs(distHome - 13.5) * 1.5 - forwardDot * 1.15 + crowdPenalty + (score - distHome);
          } else if (type === 'refinery' && crystalAnchor) {
            const dCry = Math.hypot(cx - crystalAnchor.tx, cz - crystalAnchor.tz);
            score = Math.abs(dCry - 4.5) * 1.8 + distHome * 0.35 + (score - distHome);
          } else if ((type === 'extractor' || type === 'smelter') && scrapAnchor) {
            const dScrap = Math.hypot(cx - scrapAnchor.tx, cz - scrapAnchor.tz);
            score = Math.abs(dScrap - 4.5) * 1.8 + distHome * 0.35 + (score - distHome);
          } else if (isDefense) {
            // Place defenses in an interlocking forward arc 7-11 tiles out, spaced >= 3.5 tiles apart
            const crowdPenalty = computeDefenseCrowdPenalty(cx, cz, ownDefenses, 3.5, 12, 5.0, 4);
            score = Math.abs(distHome - 9.0) * 1.5 - forwardDot * 1.1 + crowdPenalty + (score - distHome);
          } else if (isProduction) {
            // Production structures sit at mid-ring (5-8 tiles) facing slightly forward with open exits
            score = Math.abs(distHome - 6.5) * 1.3 - forwardDot * 0.45 + (score - distHome);
          } else if (isBackline) {
            // High-value tech/power/launchpad/wonder sit behind the Yard with spread
            let powerClusterPenalty = 0;
            if (type === 'power') {
              let nearPowers = 0;
              for (let i = 0; i < ownPowers.length; i++) {
                if (Math.hypot(cx - ownPowers[i].tx, cz - ownPowers[i].tz) < 4.5) nearPowers++;
              }
              if (nearPowers >= 2) powerClusterPenalty = 8;
            }
            score = Math.abs(distHome - 6.0) * 1.1 + forwardDot * 0.65 + powerClusterPenalty + (score - distHome);
          }
        }

        scored.push({
          tx,
          tz,
          x: round1(cx * TILE_SIZE),
          z: round1(cz * TILE_SIZE),
          distTiles: round1(distAnchor),
          score: round1(score),
        });
      }
    }
    // If explicit near with no special zone, stop once we have enough local candidates to stay fast
    if (hasExplicitNear && zone === 'auto' && scored.length >= Math.max(maxResults * 4, 12)) {
      break;
    }
  }

  if (scored.length > 0) {
    scored.sort(
      (a, b) =>
        (a.score ?? a.distTiles) - (b.score ?? b.distTiles) || a.distTiles - b.distTiles || a.tx - b.tx || a.tz - b.tz
    );
    return scored.slice(0, maxResults);
  }

  // Note: Do NOT fall back to placing walls inside the base (ring 2+) once the perimeter ring is full.
  return [];
}

export function buildPlacementSearchOptions(
  input: { near?: PlacementSearchOptions['near']; maxRadius?: number; zone?: PlacementZone },
  reserved: readonly PendingPlacementFootprint[]
): PlacementSearchOptions {
  return {
    near: input.near,
    reserved,
    ...(typeof input.maxRadius === 'number' ? { maxRadius: input.maxRadius } : {}),
    ...(input.zone ? { zone: input.zone } : {}),
  };
}

export function findValidBuildingPlacement(
  sim: WebMcpSimLike | null | undefined,
  team: number,
  type: string,
  opts: PlacementSearchOptions = {}
): { tx: number; tz: number } | null {
  const hits = findValidBuildingPlacements(sim, team, type, { ...opts, maxResults: 1 });
  return hits.length > 0 ? { tx: hits[0].tx, tz: hits[0].tz } : null;
}
