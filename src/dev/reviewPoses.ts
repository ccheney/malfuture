/**
 * Deterministic fixed-pose camera definitions for Phase Review Screenshots (Issue #37).
 * Pure module (zero DOM/WebGL imports) so unit tests and dev capture tools share one contract.
 */

import { CAMERA_DEFAULTS } from '../engine/camera.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { MAP_CATALOG } from '../game/config.js';

/** Astronomical midnight in `lighting.ts`: elev = cos((0.85 - 0.35) * 2pi) = -1.0 -> full nightSmooth = 1.0. */
export const REVIEW_NIGHT_TIME_OF_DAY = 0.85;

/** Fixed render time (seconds) locked during dev review captures for deterministic clouds/water/neon. */
export const REVIEW_FIXED_TIME_SEC = 12.0;

/** Close-up camera height for outskirts/POI review shots. */
export const REVIEW_OUTSKIRTS_HEIGHT = 30;

/** Ordered list of all 21 preset map IDs (excludes custom 'procedural'). */
export const PRESET_MAP_IDS: readonly string[] = Object.freeze(
  MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id)
);

export type ReviewPoseKind = 'night_overview' | 'spawn' | 'outskirts' | 'structure' | 'scene';

export interface ReviewPose {
  id: string;
  kind: ReviewPoseKind;
  label: string;
  x: number;
  z: number;
  height: number;
  yawDeg: number;
  timeOfDay: number;
  spawnIndex?: number;
}

export interface ReviewPoseMapInput {
  id?: string;
  size?: number;
  worldSize?: number;
  spawns?: ReadonlyArray<{ tx: number; tz: number }>;
  bridges?: ReadonlyArray<{ x?: number; z?: number; tx?: number; tz?: number }>;
  tunnels?: ReadonlyArray<{ x?: number; z?: number; cx: number; cz: number; ax?: number; az?: number }>;
  props?: ReadonlyArray<{ type: string; x: number; z: number }>;
  severedOverpass?: { tx: number; tz: number } | null;
  urbanDistricts?: ReadonlyArray<{ cx: number; cz: number; label?: string }>;
  salvageNodes?: ReadonlyArray<{ tx: number; tz: number }>;
  seepNodes?: ReadonlyArray<{ tx: number; tz: number }>;
}

export interface ComputeReviewPosesOptions {
  timeOfDay?: number;
  outskirtsCount?: number;
}

interface OutskirtCandidate {
  tag: string;
  x: number;
  z: number;
  category: 'bridge' | 'tunnel' | 'district' | 'salvage' | 'seep' | 'quadrant';
}

export function normalizeTimeOfDay(rawTod: number | undefined, fallback = REVIEW_NIGHT_TIME_OF_DAY): number {
  if (rawTod === undefined || !Number.isFinite(rawTod)) return fallback;
  if (rawTod >= 0 && rawTod < 1) return rawTod;
  const wrapped = ((rawTod % 1) + 1) % 1;
  return wrapped === 1 ? 0 : wrapped;
}

function roundCoord(val: number): number {
  return Math.round(val * 1000) / 1000;
}

/**
 * Compute the exact Construction Yard world center for a spawn tile, matching
 * `Simulation._initStartingForces` (`yard` is 4x4).
 */
export function getSpawnYardCenter(
  spawn: { tx: number; tz: number },
  mapSize = MAP_SIZE,
  tileSize = TILE_SIZE
): { x: number; z: number } {
  const yardTx = clamp(spawn.tx - 2, 1, mapSize - 5);
  const yardTz = clamp(spawn.tz - 2, 1, mapSize - 5);
  return {
    x: roundCoord((yardTx + 2) * tileSize),
    z: roundCoord((yardTz + 2) * tileSize),
  };
}

/**
 * Compute the deterministic list of review camera poses for a generated map:
 *   1. Full zoom-out at night (`night_overview`)
 *   2. Default start view for each spawn (`spawn_0` .. `spawn_{N-1}`)
 *   3. 3 outskirts close-ups (`outskirts_0` .. `outskirts_2`)
 *   4. One close-up per world-graph structure the map has, so each is reviewed on a fixed frame:
 *      `structure_tunnel_portal` (the first tunnel's entry end), `structure_pipe_bridge` (the first
 *      `pipeBridge` prop) and `structure_severed_overpass` (the severed-overpass site).
 */
export function computeReviewPoses(map: ReviewPoseMapInput, options: ComputeReviewPosesOptions = {}): ReviewPose[] {
  const mapSize: number =
    typeof map.size === 'number' && Number.isFinite(map.size) && map.size > 0 ? map.size : MAP_SIZE;
  const worldSize: number =
    typeof map.worldSize === 'number' && Number.isFinite(map.worldSize) && map.worldSize > 0
      ? map.worldSize
      : WORLD_SIZE;
  const tileSize = worldSize / mapSize;
  const timeOfDay = normalizeTimeOfDay(options.timeOfDay);
  const outskirtsTarget = clamp(Math.floor(options.outskirtsCount ?? 3), 2, 3);
  const yawDeg = CAMERA_DEFAULTS.yawDeg;

  const poses: ReviewPose[] = [];

  // 1. Full zoom-out at night
  poses.push({
    id: 'night_overview',
    kind: 'night_overview',
    label: 'Full zoom-out at night',
    x: roundCoord(worldSize * 0.5),
    z: roundCoord(worldSize * 0.5),
    height: CAMERA_DEFAULTS.maxHeight,
    yawDeg,
    timeOfDay,
  });

  // 2. Default start view for each spawn
  const spawns = Array.isArray(map.spawns) ? map.spawns : [];
  const spawnCenters: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < spawns.length; i++) {
    const center = getSpawnYardCenter(spawns[i], mapSize, tileSize);
    spawnCenters.push(center);
    poses.push({
      id: `spawn_${i}`,
      kind: 'spawn',
      label: `Spawn ${i + 1} start view`,
      x: center.x,
      z: center.z,
      height: CAMERA_DEFAULTS.defaultHeight,
      yawDeg,
      timeOfDay,
      spawnIndex: i,
    });
  }

  // 3. 2-3 outskirts close-ups: prioritize diverse features away from spawns and each other
  const margin = Math.min(24, worldSize * 0.12);
  const clampPoint = (x: number, z: number): { x: number; z: number } => ({
    x: roundCoord(clamp(x, margin, worldSize - margin)),
    z: roundCoord(clamp(z, margin, worldSize - margin)),
  });

  const bridges = Array.isArray(map.bridges) ? map.bridges : [];
  const tunnels = Array.isArray(map.tunnels) ? map.tunnels : [];
  const districts = Array.isArray(map.urbanDistricts) ? map.urbanDistricts : [];
  const salvages = Array.isArray(map.salvageNodes) ? map.salvageNodes : [];
  const seeps = Array.isArray(map.seepNodes) ? map.seepNodes : [];

  const toBridgePt = (b: (typeof bridges)[number]) =>
    clampPoint(
      typeof b.x === 'number' ? b.x : ((b.tx ?? mapSize * 0.5) + 0.5) * tileSize,
      typeof b.z === 'number' ? b.z : ((b.tz ?? mapSize * 0.5) + 0.5) * tileSize
    );
  const toTunnelPt = (t: (typeof tunnels)[number]) =>
    clampPoint(
      typeof t.x === 'number' ? t.x : (t.cx + 0.5) * tileSize,
      typeof t.z === 'number' ? t.z : (t.cz + 0.5) * tileSize
    );
  const toDistrictPt = (d: (typeof districts)[number]) => clampPoint((d.cx + 0.5) * tileSize, (d.cz + 0.5) * tileSize);
  const toTilePt = (n: { tx: number; tz: number }) => clampPoint((n.tx + 0.5) * tileSize, (n.tz + 0.5) * tileSize);

  const candidates: OutskirtCandidate[] = [];
  if (bridges.length > 0) {
    candidates.push({ tag: 'bridge crossing', ...toBridgePt(bridges[0]), category: 'bridge' });
  }
  if (tunnels.length > 0) {
    candidates.push({ tag: 'tunnel portal', ...toTunnelPt(tunnels[0]), category: 'tunnel' });
  }
  for (let i = 0; i < Math.min(2, districts.length); i++) {
    candidates.push({
      tag: districts[i].label || `district ${i + 1}`,
      ...toDistrictPt(districts[i]),
      category: 'district',
    });
  }
  if (salvages.length > 0) {
    candidates.push({ tag: 'frontier salvage outpost', ...toTilePt(salvages[0]), category: 'salvage' });
  }
  if (seeps.length > 0) {
    candidates.push({ tag: 'vitrix seep', ...toTilePt(seeps[0]), category: 'seep' });
  }
  for (let i = 1; i < bridges.length; i++) {
    candidates.push({ tag: `bridge ${i + 1}`, ...toBridgePt(bridges[i]), category: 'bridge' });
  }
  for (let i = 2; i < districts.length; i++) {
    candidates.push({
      tag: districts[i].label || `district ${i + 1}`,
      ...toDistrictPt(districts[i]),
      category: 'district',
    });
  }
  for (let i = 1; i < salvages.length; i++) {
    candidates.push({ tag: `salvage outpost ${i + 1}`, ...toTilePt(salvages[i]), category: 'salvage' });
  }
  for (let i = 1; i < seeps.length; i++) {
    candidates.push({ tag: `vitrix seep ${i + 1}`, ...toTilePt(seeps[i]), category: 'seep' });
  }

  const quadrantRatios: ReadonlyArray<readonly [number, number, string]> = [
    [0.25, 0.25, 'northwest quadrant'],
    [0.75, 0.25, 'northeast quadrant'],
    [0.75, 0.75, 'southeast quadrant'],
    [0.25, 0.75, 'southwest quadrant'],
    [0.5, 0.22, 'north corridor'],
    [0.5, 0.78, 'south corridor'],
  ];
  for (const [rx, rz, label] of quadrantRatios) {
    candidates.push({
      tag: label,
      ...clampPoint(worldSize * rx, worldSize * rz),
      category: 'quadrant',
    });
  }

  const chosen: OutskirtCandidate[] = [];
  const trySelect = (minSpawnDist: number, minPeerDist: number) => {
    for (const cand of candidates) {
      if (chosen.length >= outskirtsTarget) break;
      const nearSpawn = spawnCenters.some((s) => Math.hypot(cand.x - s.x, cand.z - s.z) < minSpawnDist);
      if (nearSpawn) continue;
      const nearChosen = chosen.some((c) => Math.hypot(cand.x - c.x, cand.z - c.z) < minPeerDist);
      if (nearChosen) continue;
      chosen.push(cand);
    }
  };

  trySelect(36, 48);
  if (chosen.length < outskirtsTarget) {
    trySelect(20, 32);
  }
  if (chosen.length < outskirtsTarget) {
    trySelect(0, 16);
  }

  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    poses.push({
      id: `outskirts_${i}`,
      kind: 'outskirts',
      label: `Outskirts close-up (${c.tag})`,
      x: c.x,
      z: c.z,
      height: REVIEW_OUTSKIRTS_HEIGHT,
      yawDeg,
      timeOfDay,
    });
  }

  // 4. Structure close-ups, in a fixed order, only for structures the map has.
  const structures: Array<{ id: string; label: string; x: number; z: number }> = [];
  const tunnel = tunnels[0];
  if (tunnel) {
    const tx = typeof tunnel.ax === 'number' ? tunnel.ax : tunnel.cx;
    const tz = typeof tunnel.az === 'number' ? tunnel.az : tunnel.cz;
    structures.push({
      id: 'structure_tunnel_portal',
      label: 'Tunnel portal',
      x: (tx + 0.5) * tileSize,
      z: (tz + 0.5) * tileSize,
    });
  }
  // Prefer a pipe bridge the camera can centre on (inside the clamp margin); else the first one.
  const pipeBridges = Array.isArray(map.props) ? map.props.filter((pr) => pr.type === 'pipeBridge') : [];
  const pipeBridge =
    pipeBridges.find(
      (pr) => pr.x >= margin && pr.x <= worldSize - margin && pr.z >= margin && pr.z <= worldSize - margin
    ) ?? pipeBridges[0];
  if (pipeBridge) {
    structures.push({ id: 'structure_pipe_bridge', label: 'Pipe bridge', x: pipeBridge.x, z: pipeBridge.z });
  }
  const severed = map.severedOverpass;
  if (severed) {
    structures.push({
      id: 'structure_severed_overpass',
      label: 'Severed overpass',
      x: (severed.tx + 0.5) * tileSize,
      z: (severed.tz + 0.5) * tileSize,
    });
  }
  for (const st of structures) {
    poses.push({
      id: st.id,
      kind: 'structure',
      label: `Structure close-up (${st.label})`,
      ...clampPoint(st.x, st.z),
      height: REVIEW_OUTSKIRTS_HEIGHT,
      yawDeg,
      timeOfDay,
    });
  }

  return poses;
}

/** Map fields `computeSceneReviewPoses` reads (Phase 2a scene sites and their spur links). */
export interface ReviewSceneMapInput {
  size?: number;
  worldSize?: number;
  sceneSites?: ReadonlyArray<{
    id: string;
    tier: string;
    tx: number;
    tz: number;
    spurLinkId: number | null;
    propIds: readonly number[];
    rule?: unknown;
  }>;
  worldGraph?: { links: ReadonlyArray<{ id: number; path: ReadonlyArray<readonly [number, number]> }> } | null;
}

/**
 * Fixed scene close-ups (#22), one per kind the map has, in this order:
 *   `scene_hero`      the first hero-tier scenic site,
 *   `scene_objective` the first objective kit site that placed props,
 *   `scene_spur`      the road end of the first scenic site's spur, midway to the site, so the frame shows
 *                     the spur joining its road.
 * Sites are taken in `map.sceneSites` order, preferring one the camera can centre on (inside the clamp
 * margin). Kept apart from `computeReviewPoses` so its pose list stays as it was; review mode appends these.
 */
export function computeSceneReviewPoses(
  map: ReviewSceneMapInput,
  options: Pick<ComputeReviewPosesOptions, 'timeOfDay'> = {}
): ReviewPose[] {
  const mapSize = typeof map.size === 'number' && Number.isFinite(map.size) && map.size > 0 ? map.size : MAP_SIZE;
  const worldSize =
    typeof map.worldSize === 'number' && Number.isFinite(map.worldSize) && map.worldSize > 0
      ? map.worldSize
      : WORLD_SIZE;
  const tileSize = worldSize / mapSize;
  const timeOfDay = normalizeTimeOfDay(options.timeOfDay);
  const margin = Math.min(24, worldSize * 0.12);
  const inside = (x: number, z: number): boolean =>
    x >= margin && x <= worldSize - margin && z >= margin && z <= worldSize - margin;
  const sites = Array.isArray(map.sceneSites) ? map.sceneSites : [];
  const linkById = new Map((map.worldGraph?.links || []).map((l) => [l.id, l]));

  type Frame = { x: number; z: number };
  const siteFrame = (s: { tx: number; tz: number }): Frame => ({
    x: (s.tx + 0.5) * tileSize,
    z: (s.tz + 0.5) * tileSize,
  });
  const spurFrame = (s: (typeof sites)[number]): Frame | null => {
    const link = s.spurLinkId === null ? undefined : linkById.get(s.spurLinkId);
    if (!link || link.path.length < 2) return null;
    const [rx, rz] = link.path[0];
    return { x: ((rx + s.tx) * 0.5 + 0.5) * tileSize, z: ((rz + s.tz) * 0.5 + 0.5) * tileSize };
  };
  const pick = (frames: Array<Frame | null>): Frame | null => {
    const real = frames.filter((f): f is Frame => f !== null);
    return real.find((f) => inside(f.x, f.z)) ?? real[0] ?? null;
  };

  const picks: Array<{ id: string; label: string; frame: Frame | null }> = [
    {
      id: 'scene_hero',
      label: 'Hero scene kit',
      frame: pick(sites.filter((s) => !s.rule && s.tier === 'hero').map(siteFrame)),
    },
    {
      id: 'scene_objective',
      label: 'Objective scene kit',
      frame: pick(sites.filter((s) => Boolean(s.rule) && s.propIds.length > 0).map(siteFrame)),
    },
    {
      id: 'scene_spur',
      label: 'Scene spur joining its road',
      frame: pick(sites.filter((s) => !s.rule).map(spurFrame)),
    },
  ];
  const poses: ReviewPose[] = [];
  for (const { id, label, frame } of picks) {
    if (!frame) continue;
    poses.push({
      id,
      kind: 'scene',
      label: `Scene close-up (${label})`,
      x: roundCoord(clamp(frame.x, margin, worldSize - margin)),
      z: roundCoord(clamp(frame.z, margin, worldSize - margin)),
      height: REVIEW_OUTSKIRTS_HEIGHT,
      yawDeg: CAMERA_DEFAULTS.yawDeg,
      timeOfDay,
    });
  }
  return poses;
}
