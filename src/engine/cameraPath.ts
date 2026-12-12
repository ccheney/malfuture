/**
 * Render-only Camera Path & Keyframe Interpolation System (#103).
 *
 * Purely reads `worldGraph` data to construct eased position+height camera paths
 * with fixed 48° pitch (`CAMERA_DEFAULTS.pitchDeg`). Never mutates simulation state,
 * never explores fog, and always terminates on the exact target/return pose without
 * altering a saved zoom.
 */

import { CAMERA_DEFAULTS, type RTSCamera } from './camera.js';
import { introGlideProgress } from './introTimeline.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp, lerp } from './math.js';
import type { Link, Place, WorldGraph } from '../game/types.js';

export const CAMERA_PATH_FIXED_PITCH_DEG = CAMERA_DEFAULTS.pitchDeg;

export type CameraPathEase = 'linear' | 'smoothstep' | 'easeInOutCubic' | 'easeOutCubic' | 'easeInCubic' | 'hold';

export interface CameraPose {
  x: number;
  z: number;
  height: number;
  pitchDeg?: number;
}

export interface CameraPathKeyframe {
  x: number;
  z: number;
  height: number;
  time: number;
  ease?: CameraPathEase;
  label?: string;
}

export interface CameraPath {
  keyframes: CameraPathKeyframe[];
  durationSec: number;
  fixedPitchDeg: number;
  waypoints: Array<[number, number]>;
  /** Intro only. Between the two holds the camera follows a single quadratic Bézier. */
  approach?: IntroApproach;
  /** Intro only: the road the wave of lights travels along, far end first, ending at the base. */
  wavePath?: Array<[number, number]>;
}

export interface CameraPathSample extends CameraPose {
  pitchDeg: number;
  elapsedSec: number;
  progress: number;
  done: boolean;
  label?: string;
}

export interface WorldOrTilePoint {
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  name?: string;
}

export interface MatchIntroPathOptions {
  tileSize?: number;
  mapSize?: number;
  durationSec?: number;
  maxHeight?: number;
  minHeight?: number;
  /** Optional pre-filtered decoration landmark on the player's side (never a rule kit or enemy base). */
  landmark?: WorldOrTilePoint | null;
  /** Optional explicit enemy spawn coordinates to reinforce player-side Voronoi bounds. */
  enemySpawns?: ReadonlyArray<WorldOrTilePoint>;
  /** Live viewport aspect ratio (width / height) used to keep other starts out of the frame. Default 16:9. */
  aspect?: number;
  /** Camera yaw in radians (default `CAMERA_DEFAULTS.yawDeg`). */
  yawRad?: number;
  /** Extra ground margin around another start that must stay out of frame (default 4 tiles). */
  framingMargin?: number;
}

export interface PlaceTourPathOptions {
  tileSize?: number;
  mapSize?: number;
  hopDurationSec?: number;
  dwellSec?: number;
  tourHeight?: number;
}

export type ExploredPlaceInput = Place | string | (WorldOrTilePoint & { id?: number; kind?: string });

const DEG2RAD = Math.PI / 180;
const ROAD_CLASSES: ReadonlySet<string> = new Set(['highway', 'arterial', 'track']);

function applyEase(u: number, ease: CameraPathEase): number {
  const t = clamp(u, 0, 1);
  switch (ease) {
    case 'hold':
      return t >= 1 ? 1 : 0;
    case 'linear':
      return t;
    case 'smoothstep':
      return t * t * (3 - 2 * t);
    case 'easeInCubic':
      return t * t * t;
    case 'easeOutCubic':
      return 1 - Math.pow(1 - t, 3);
    case 'easeInOutCubic':
    default:
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

function resolveWorldPoint(
  pt: WorldOrTilePoint | null | undefined,
  tileSize: number,
  fallbackX: number,
  fallbackZ: number
): { x: number; z: number } {
  if (!pt) return { x: fallbackX, z: fallbackZ };
  if (typeof pt.x === 'number' && Number.isFinite(pt.x) && typeof pt.z === 'number' && Number.isFinite(pt.z)) {
    return { x: pt.x, z: pt.z };
  }
  if (typeof pt.tx === 'number' && Number.isFinite(pt.tx) && typeof pt.tz === 'number' && Number.isFinite(pt.tz)) {
    return { x: (pt.tx + 0.5) * tileSize, z: (pt.tz + 0.5) * tileSize };
  }
  return { x: fallbackX, z: fallbackZ };
}

function tileToWorld(tx: number, tz: number, tileSize: number): [number, number] {
  return [(tx + 0.5) * tileSize, (tz + 0.5) * tileSize];
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Sample a `CameraPath` at `elapsedSec`, returning interpolated position, height,
 * and fixed 48° pitch. At `elapsedSec >= path.durationSec`, returns the exact final keyframe.
 */
export function sampleCameraPath(path: CameraPath, elapsedSec: number): CameraPathSample {
  const fixedPitchDeg = CAMERA_PATH_FIXED_PITCH_DEG;
  const kfs = path.keyframes;
  if (!kfs || kfs.length === 0) {
    return {
      x: WORLD_SIZE * 0.5,
      z: WORLD_SIZE * 0.5,
      height: CAMERA_DEFAULTS.defaultHeight,
      pitchDeg: fixedPitchDeg,
      elapsedSec: 0,
      progress: 1,
      done: true,
    };
  }

  const dur = Math.max(0, path.durationSec);
  const clampedElapsed = dur > 0 ? clamp(elapsedSec, 0, dur) : 0;
  const last = kfs[kfs.length - 1];

  if (kfs.length === 1 || dur <= 0 || clampedElapsed >= last.time) {
    return {
      x: last.x,
      z: last.z,
      height: last.height,
      pitchDeg: fixedPitchDeg,
      elapsedSec: dur,
      progress: 1,
      done: true,
      label: last.label,
    };
  }

  if (clampedElapsed <= kfs[0].time) {
    return {
      x: kfs[0].x,
      z: kfs[0].z,
      height: kfs[0].height,
      pitchDeg: fixedPitchDeg,
      elapsedSec: clampedElapsed,
      progress: dur > 0 ? clamp(clampedElapsed / dur, 0, 1) : 0,
      done: false,
      label: kfs[0].label,
    };
  }

  let segIdx = 0;
  for (let i = 0; i < kfs.length - 1; i++) {
    if (clampedElapsed <= kfs[i + 1].time) {
      segIdx = i;
      break;
    }
  }

  const k0 = kfs[segIdx];
  const k1 = kfs[segIdx + 1];
  if (path.approach && clampedElapsed >= path.approach.start && clampedElapsed <= path.approach.end) {
    return {
      ...sampleApproach(path.approach, clampedElapsed),
      pitchDeg: fixedPitchDeg,
      elapsedSec: clampedElapsed,
      progress: clampedElapsed / dur,
      done: false,
      label: k1.label,
    };
  }
  const span = k1.time - k0.time;
  const localU = span > 1e-6 ? clamp((clampedElapsed - k0.time) / span, 0, 1) : 1;
  const eased = applyEase(localU, k1.ease ?? 'easeInOutCubic');

  return {
    x: lerp(k0.x, k1.x, eased),
    z: lerp(k0.z, k1.z, eased),
    height: lerp(k0.height, k1.height, eased),
    pitchDeg: fixedPitchDeg,
    elapsedSec: clampedElapsed,
    progress: clamp(clampedElapsed / dur, 0, 1),
    done: false,
    label: k1.label ?? k0.label,
  };
}

export interface CameraFocusTarget {
  targetX: number;
  goalTargetX: number;
  targetZ: number;
  goalTargetZ: number;
  height: number;
  goalHeight: number;
}

/**
 * Snap both current and goal focus position & height on a camera-like target.
 */
export function snapCameraFocus(camera: CameraFocusTarget, x: number, z: number, height: number): void {
  camera.targetX = x;
  camera.goalTargetX = x;
  camera.targetZ = z;
  camera.goalTargetZ = z;
  camera.height = height;
  camera.goalHeight = height;
}

/**
 * Apply a sampled camera path pose onto an `RTSCamera` while keeping the fixed 48° pitch.
 */
export function applyCameraPathPose(camera: RTSCamera, pose: CameraPose): void {
  camera.pitch = CAMERA_PATH_FIXED_PITCH_DEG * DEG2RAD;
  snapCameraFocus(camera, pose.x, pose.z, pose.height);
  camera.updateMatrices();
}

function forEachBasePlaceWorld(
  places: ReadonlyArray<Place>,
  tileSize: number,
  visitor: (place: Place, px: number, pz: number) => void
): void {
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p.kind !== 'base') continue;
    const [px, pz] = tileToWorld(p.tx, p.tz, tileSize);
    visitor(p, px, pz);
  }
}

function findPlayerBasePlace(
  places: ReadonlyArray<Place>,
  spawnWorldX: number,
  spawnWorldZ: number,
  tileSize: number
): Place | null {
  let bestBase: Place | null = null;
  let bestBaseD2 = Infinity;
  forEachBasePlaceWorld(places, tileSize, (p, px, pz) => {
    const d2 = (px - spawnWorldX) ** 2 + (pz - spawnWorldZ) ** 2;
    if (d2 < bestBaseD2) {
      bestBaseD2 = d2;
      bestBase = p;
    }
  });
  return bestBase;
}

function orientLinkPathTowardPlace(
  link: Link,
  targetPlaceId: number,
  placesById: Map<number, Place>,
  tileSize: number
): Array<[number, number]> {
  const raw = link.path || [];
  if (raw.length === 0) {
    const fromP = placesById.get(link.from);
    const toP = placesById.get(link.to);
    if (!fromP || !toP) return [];
    const pts: Array<[number, number]> = [
      tileToWorld(fromP.tx, fromP.tz, tileSize),
      tileToWorld(toP.tx, toP.tz, tileSize),
    ];
    return link.to === targetPlaceId ? pts : pts.reverse();
  }
  const worldPts: Array<[number, number]> = raw.map(([tx, tz]) => tileToWorld(tx, tz, tileSize));
  if (link.from === targetPlaceId && link.to !== targetPlaceId) {
    worldPts.reverse();
  } else if (link.to !== targetPlaceId) {
    const target = placesById.get(targetPlaceId);
    if (target && worldPts.length >= 2) {
      const [tx, tz] = tileToWorld(target.tx, target.tz, tileSize);
      const dStart = Math.hypot(worldPts[0][0] - tx, worldPts[0][1] - tz);
      const last = worldPts[worldPts.length - 1];
      const dEnd = Math.hypot(last[0] - tx, last[1] - tz);
      if (dStart < dEnd) worldPts.reverse();
    }
  }
  return worldPts;
}

function samplePolylineAt(pts: ReadonlyArray<readonly [number, number]>, fraction: number): [number, number] {
  if (pts.length === 0) return [WORLD_SIZE * 0.5, WORLD_SIZE * 0.5];
  if (pts.length === 1) return [pts[0][0], pts[0][1]];
  const f = clamp(fraction, 0, 1);
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(seg);
    totalLen += seg;
  }
  if (totalLen <= 1e-6) return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
  const targetDist = f * totalLen;
  let accum = 0;
  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i];
    if (accum + seg >= targetDist || i === segLens.length - 1) {
      const localT = seg > 1e-6 ? clamp((targetDist - accum) / seg, 0, 1) : 1;
      return [lerp(pts[i][0], pts[i + 1][0], localT), lerp(pts[i][1], pts[i + 1][1], localT)];
    }
    accum += seg;
  }
  const last = pts[pts.length - 1];
  return [last[0], last[1]];
}

/** The glide runs between these intro times; 0..1 s and 9..10 s are still (#104 table). */
export const INTRO_GLIDE_START_SEC = 1.0;
export const INTRO_GLIDE_END_SEC = 9.0;
interface IntroApproach {
  start: number;
  end: number;
  from: CameraPose;
  to: CameraPose;
  control: [number, number];
}

/**
 * Evaluate the curve at presentation time, including on high-refresh displays. A quintic ease has
 * zero speed and acceleration at both holds. A logarithmic descent gives equal fractional zoom per
 * unit of progress. Travel faster while high so objects don't suddenly rush past near the ground.
 */
function sampleApproach(arc: IntroApproach, elapsed: number): CameraPose {
  const { from, to, control } = arc;
  if (elapsed <= arc.start) return from;
  if (elapsed >= arc.end) return to;
  const t = (elapsed - arc.start) / (arc.end - arc.start);
  const u = introGlideProgress(t);
  const height = from.height * Math.pow(to.height / from.height, u);
  const drop = from.height - to.height;
  const s = Math.abs(drop) > 1e-5 ? (from.height - height) / drop : u;
  const a = (1 - s) * (1 - s);
  const b = 2 * s * (1 - s);
  const c = s * s;
  return {
    x: a * from.x + b * control[0] + c * to.x,
    z: a * from.z + b * control[1] + c * to.z,
    height,
  };
}

export interface FrameFootprintOptions {
  aspect?: number;
  yawRad?: number;
  pitchDeg?: number;
  fovDeg?: number;
}

/**
 * Ground footprint (y = 0) of the camera frame looking at (x, z) from `height`, with the game camera's
 * pitch, field of view and yaw. Returns the four corners (near-left, near-right, far-right, far-left).
 */
export function computeFrameFootprint(
  x: number,
  z: number,
  height: number,
  opts: FrameFootprintOptions = {}
): Array<[number, number]> {
  const pitch = (opts.pitchDeg ?? CAMERA_DEFAULTS.pitchDeg) * DEG2RAD;
  const yaw = opts.yawRad ?? CAMERA_DEFAULTS.yawDeg * DEG2RAD;
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 16 / 9;
  const tanY = Math.tan(((opts.fovDeg ?? CAMERA_DEFAULTS.fovDeg) * DEG2RAD) / 2);
  const tanX = tanY * aspect;
  const horiz = height / Math.tan(pitch);
  const eye = [x - Math.sin(yaw) * horiz, height, z + Math.cos(yaw) * horiz];
  let fx = x - eye[0];
  let fy = -eye[1];
  let fz = z - eye[2];
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  // right = forward x up(0,1,0); camera up = right x forward
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const corners: Array<[number, number]> = [];
  const signs: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let i = 0; i < signs.length; i++) {
    const [sx, sy] = signs[i];
    const dx = fx + rx * tanX * sx + ux * tanY * sy;
    const dy = fy + uy * tanY * sy;
    const dz = fz + rz * tanX * sx + uz * tanY * sy;
    // Rays at or above the horizon never meet the ground: cap them far out along their direction
    const tHit = dy < -1e-4 ? -eye[1] / dy : (WORLD_SIZE * 4) / Math.max(Math.hypot(dx, dz), 1e-4);
    corners.push([eye[0] + dx * tHit, eye[2] + dz * tHit]);
  }
  return corners;
}

function distanceToConvexPolygon(px: number, pz: number, poly: ReadonlyArray<readonly [number, number]>): number {
  let inside = true;
  let minD = Infinity;
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const cross = ex * (pz - a[1]) - ez * (px - a[0]);
    const s = cross > 0 ? 1 : cross < 0 ? -1 : 0;
    if (s !== 0) {
      if (sign === 0) sign = s;
      else if (s !== sign) inside = false;
    }
    const len2 = ex * ex + ez * ez || 1;
    const h = clamp(((px - a[0]) * ex + (pz - a[1]) * ez) / len2, 0, 1);
    minD = Math.min(minD, Math.hypot(px - (a[0] + ex * h), pz - (a[1] + ez * h)));
  }
  return inside ? 0 : minD;
}

/**
 * True when no point (another player's start) lies inside the frame footprint or within `margin` of it.
 */
export function frameExcludesPoints(
  x: number,
  z: number,
  height: number,
  points: ReadonlyArray<{ x: number; z: number }>,
  opts: FrameFootprintOptions & { margin?: number } = {}
): boolean {
  if (points.length === 0) return true;
  const poly = computeFrameFootprint(x, z, height, opts);
  const margin = Math.max(0, opts.margin ?? 0);
  for (let i = 0; i < points.length; i++) {
    if (distanceToConvexPolygon(points[i].x, points[i].z, poly) <= margin) return false;
  }
  return true;
}

/**
 * The scene site the intro passes on its way in: on the player's side of the map centre, at least 40 units from
 * every rival start and 12 nearer the player than any of them, never a rule kit or hazard. Hero and major sites win
 * ties; a site inside the Yard footprint is penalised (#104).
 */
export interface IntroSceneSiteLike {
  id?: string;
  name?: string;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  tier?: string;
  rule?: unknown;
  hazardKind?: string;
}

export interface IntroMapLike {
  size?: number;
  spawns?: Array<{ tx: number; tz: number }>;
  worldGraph?: import('../game/types.js').WorldGraph;
  sceneSites?: IntroSceneSiteLike[];
}

export function findNearestDecorationLandmark(
  mapData: IntroMapLike | null | undefined,
  spawnX: number,
  spawnZ: number,
  enemySpawns: ReadonlyArray<{ x: number; z: number }>,
  isExplored?: (x: number, z: number) => boolean
): { x: number; z: number; name?: string } | null {
  const sites = Array.isArray(mapData?.sceneSites) ? mapData!.sceneSites! : [];
  if (sites.length === 0) return null;
  const worldSz = (mapData?.size || MAP_SIZE) * TILE_SIZE;
  const midX = worldSz * 0.5;
  const midZ = worldSz * 0.5;
  const toSpawnX = spawnX - midX;
  const toSpawnZ = spawnZ - midZ;
  const spawnDist = Math.hypot(toSpawnX, toSpawnZ);

  let best: { x: number; z: number; name?: string } | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || s.rule || s.hazardKind) continue;
    const sx =
      typeof s.x === 'number' && Number.isFinite(s.x) ? s.x : typeof s.tx === 'number' ? (s.tx + 0.5) * TILE_SIZE : NaN;
    const sz =
      typeof s.z === 'number' && Number.isFinite(s.z) ? s.z : typeof s.tz === 'number' ? (s.tz + 0.5) * TILE_SIZE : NaN;
    if (!Number.isFinite(sx) || !Number.isFinite(sz) || (isExplored && !isExplored(sx, sz))) continue;

    if (spawnDist > 12) {
      const dot = (sx - midX) * toSpawnX + (sz - midZ) * toSpawnZ;
      if (dot <= 0) continue;
    }
    const dPlayer = Math.hypot(sx - spawnX, sz - spawnZ);
    let safeFromEnemies = true;
    for (let ei = 0; ei < enemySpawns.length; ei++) {
      const e = enemySpawns[ei];
      const dEnemy = Math.hypot(sx - e.x, sz - e.z);
      if (dEnemy < 40 || dPlayer >= dEnemy - 12) {
        safeFromEnemies = false;
        break;
      }
    }
    if (!safeFromEnemies) continue;
    // Prefer a visible decoration landmark outside the immediate Yard footprint
    const distPenalty = dPlayer < 12 ? 40 + (12 - dPlayer) : dPlayer;
    const tierBonus = s.tier === 'hero' ? -10 : s.tier === 'major' ? -5 : 0;
    const score = distPenalty + tierBonus;
    if (score < bestScore) {
      bestScore = score;
      best = { x: sx, z: sz, name: s.name };
    }
  }
  return best;
}

/**
 * Build the 10-second staged match intro camera path from the `worldGraph` highway link
 * leading to the player's base. Strictly stays on the player's side of the map and ends
 * on the exact `defaultPose` (position & height) without altering a saved zoom.
 */
export function buildMatchIntroPath(
  worldGraph: WorldGraph | null | undefined,
  spawnPos: WorldOrTilePoint,
  defaultPose: CameraPose,
  options: MatchIntroPathOptions = {}
): CameraPath {
  const tileSize = options.tileSize ?? TILE_SIZE;
  const mapSize = options.mapSize ?? MAP_SIZE;
  const worldSize = mapSize * tileSize;
  const margin = Math.min(14, worldSize * 0.08);
  const centerX = worldSize * 0.5;
  const centerZ = worldSize * 0.5;

  const spawnWorld = resolveWorldPoint(spawnPos, tileSize, defaultPose.x, defaultPose.z);
  const totalDur = Math.max(0.1, options.durationSec ?? 10.0);
  const timeScale = totalDur / 10.0;

  const minH = options.minHeight ?? CAMERA_DEFAULTS.minHeight;
  const maxH = options.maxHeight ?? CAMERA_DEFAULTS.maxHeight;
  const endH = defaultPose.height;
  const holdH = clamp(Math.max(84, endH), minH, maxH);

  const places = Array.isArray(worldGraph?.places) ? worldGraph!.places : [];
  const links = Array.isArray(worldGraph?.links) ? worldGraph!.links : [];
  const placesById = new Map<number, Place>();
  for (let i = 0; i < places.length; i++) {
    placesById.set(places[i].id, places[i]);
  }

  // Collect enemy base locations so every intermediate keyframe stays strictly on the player's side
  const enemyPoints: Array<{ x: number; z: number }> = [];
  const enemyMinSep = 16 * tileSize;
  forEachBasePlaceWorld(places, tileSize, (_p, px, pz) => {
    if (Math.hypot(px - spawnWorld.x, pz - spawnWorld.z) > enemyMinSep) {
      enemyPoints.push({ x: px, z: pz });
    }
  });
  if (Array.isArray(options.enemySpawns)) {
    for (let i = 0; i < options.enemySpawns.length; i++) {
      const ep = resolveWorldPoint(options.enemySpawns[i], tileSize, NaN, NaN);
      if (Number.isFinite(ep.x) && Number.isFinite(ep.z)) {
        if (Math.hypot(ep.x - spawnWorld.x, ep.z - spawnWorld.z) > enemyMinSep) {
          enemyPoints.push(ep);
        }
      }
    }
  }

  const spawnDx = spawnWorld.x - centerX;
  const spawnDz = spawnWorld.z - centerZ;
  const spawnDistFromCenter = Math.hypot(spawnDx, spawnDz);
  const spawnDirX = spawnDistFromCenter > 1e-3 ? spawnDx / spawnDistFromCenter : 0;
  const spawnDirZ = spawnDistFromCenter > 1e-3 ? spawnDz / spawnDistFromCenter : 0;
  const halfPlaneMinDot = spawnDistFromCenter > 12 ? Math.min(6, spawnDistFromCenter * 0.12) : -Infinity;
  const enemyKeepoutDist = Math.min(44, spawnDistFromCenter > 1 ? spawnDistFromCenter * 0.7 : 44);

  const isPlayerSidePoint = (x: number, z: number): boolean => {
    if (spawnDistFromCenter > 12) {
      const dot = (x - centerX) * spawnDirX + (z - centerZ) * spawnDirZ;
      if (dot < halfPlaneMinDot) return false;
    }
    const dSpawn = Math.hypot(x - spawnWorld.x, z - spawnWorld.z);
    for (let i = 0; i < enemyPoints.length; i++) {
      const e = enemyPoints[i];
      const dEnemy = Math.hypot(x - e.x, z - e.z);
      if (dEnemy < enemyKeepoutDist) return false;
      if (dSpawn > dEnemy - 12) return false;
    }
    return true;
  };

  const clampToPlayerSide = (rawX: number, rawZ: number): [number, number] => {
    const cx = clamp(rawX, margin, worldSize - margin);
    const cz = clamp(rawZ, margin, worldSize - margin);
    if (isPlayerSidePoint(cx, cz)) return [cx, cz];
    // Binary-search along segment toward player spawn until strictly on player's side
    let lo = 0;
    let hi = 1;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) * 0.5;
      const mx = lerp(cx, spawnWorld.x, mid);
      const mz = lerp(cz, spawnWorld.z, mid);
      if (isPlayerSidePoint(mx, mz)) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return [
      clamp(lerp(cx, spawnWorld.x, hi), margin, worldSize - margin),
      clamp(lerp(cz, spawnWorld.z, hi), margin, worldSize - margin),
    ];
  };

  // Locate the highway (or road) link leading to the player's base
  const basePlace = findPlayerBasePlace(places, spawnWorld.x, spawnWorld.z, tileSize);
  let chosenPolyline: Array<[number, number]> = [];
  if (basePlace && links.length > 0) {
    const candidates = links.filter((l) => l.from === basePlace.id || l.to === basePlace.id);
    const scoreLink = (l: Link): number => {
      const clsRank = l.cls === 'highway' ? 4000 : l.cls === 'arterial' ? 3000 : ROAD_CLASSES.has(l.cls) ? 2000 : 1000;
      const otherId = l.from === basePlace.id ? l.to : l.from;
      const other = placesById.get(otherId);
      const pts = orientLinkPathTowardPlace(l, basePlace.id, placesById, tileSize);
      let playerSideCount = 0;
      for (let i = 0; i < pts.length; i++) {
        if (isPlayerSidePoint(pts[i][0], pts[i][1])) playerSideCount++;
      }
      const playerRatio = pts.length > 0 ? playerSideCount / pts.length : 0;
      const otherBonus = other && other.kind === 'district' ? 250 : other && other.kind === 'junction' ? 150 : 0;
      return clsRank + playerRatio * 500 + otherBonus + Math.min(200, pts.length * 4);
    };
    candidates.sort((a, b) => scoreLink(b) - scoreLink(a));
    if (candidates.length > 0) {
      chosenPolyline = orientLinkPathTowardPlace(candidates[0], basePlace.id, placesById, tileSize);
    }
  }

  // Clamp every polyline vertex strictly to the player's side
  const safePolyline: Array<[number, number]> = [];
  for (let i = 0; i < chosenPolyline.length; i++) {
    const pt = clampToPlayerSide(chosenPolyline[i][0], chosenPolyline[i][1]);
    if (
      safePolyline.length === 0 ||
      Math.hypot(pt[0] - safePolyline[safePolyline.length - 1][0], pt[1] - safePolyline[safePolyline.length - 1][1]) >
        0.5
    ) {
      safePolyline.push(pt);
    }
  }

  // Fallback synthetic highway approach on the player's side if graph has no road links yet
  const syntheticRoad = safePolyline.length < 2;
  if (syntheticRoad) {
    const fallbackStart = clampToPlayerSide(lerp(centerX, spawnWorld.x, 0.35), lerp(centerZ, spawnWorld.z, 0.35));
    const fallbackMid = clampToPlayerSide(lerp(centerX, spawnWorld.x, 0.72), lerp(centerZ, spawnWorld.z, 0.72));
    safePolyline.length = 0;
    safePolyline.push(fallbackStart, fallbackMid, [
      clamp(spawnWorld.x, margin, worldSize - margin),
      clamp(spawnWorld.z, margin, worldSize - margin),
    ]);
  }

  // Compose the first frame around the near side of the highway. Distant junctions are often
  // buried in fog. Keep the known approach in view instead of starting over an empty skyline.
  const hwMid = samplePolylineAt(safePolyline, 0.42);
  const roadFar = safePolyline[0];
  const approachX = lerp(centerX, roadFar[0], 0.64) - defaultPose.x;
  const approachZ = lerp(centerZ, roadFar[1], 0.64) - defaultPose.z;
  const reach = Math.hypot(approachX, approachZ);
  // With no real highway, use a wider establishing shot down the synthetic road.
  const distance = clamp(reach, 14 * tileSize, (syntheticRoad ? 36 : 24) * tileSize);
  const startAt = (dx: number, dz: number): [number, number] =>
    clampToPlayerSide(defaultPose.x + dx * distance, defaultPose.z + dz * distance);
  let holdPos = reach > 1 ? startAt(approachX / reach, approachZ / reach) : startAt(0, -1);
  // A central co-op spawn can have the entire road on a neighbour's side. Find room for a
  // short dolly instead of pinning the camera dead still over the base.
  const offset = ([x, z]: [number, number]) => Math.hypot(x - defaultPose.x, z - defaultPose.z);
  if (offset(holdPos) < 8 * tileSize) {
    for (let i = 0; i < 8; i++) {
      const candidate = startAt(Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4));
      if (offset(candidate) > offset(holdPos)) holdPos = candidate;
    }
  }

  // The road and landmark guide the bend, never a detour through a point behind the base.
  // Limiting the sideways offset to a third of the approach keeps distance to home decreasing.
  const dx = holdPos[0] - defaultPose.x;
  const dz = holdPos[1] - defaultPose.z;
  const length = Math.hypot(dx, dz);
  const normalX = -dz / (length || 1);
  const normalZ = dx / (length || 1);
  const side = (x: number, z: number) => (x - defaultPose.x) * normalX + (z - defaultPose.z) * normalZ;
  const scene = resolveWorldPoint(options.landmark, tileSize, hwMid[0], hwMid[1]);
  const guide = isPlayerSidePoint(scene.x, scene.z) ? side(scene.x, scene.z) : 0;
  const bias = lerp(side(...hwMid), guide, 0.6);
  const bend = (bias < 0 ? -1 : 1) * clamp(Math.abs(bias), length * 0.16, length / 3);
  const control = clampToPlayerSide(
    defaultPose.x + dx * 0.5 + normalX * bend,
    defaultPose.z + dz * 0.5 + normalZ * bend
  );

  const approach: IntroApproach = {
    start: INTRO_GLIDE_START_SEC * timeScale,
    end: INTRO_GLIDE_END_SEC * timeScale,
    from: { x: holdPos[0], z: holdPos[1], height: holdH },
    control,
    to: { x: defaultPose.x, z: defaultPose.z, height: endH },
  };

  // Fit one opening height to the entire shot. Correcting individual frames while moving caused
  // sharp vertical jolts whenever a neighbouring start grazed the edge of the viewport.
  const framing = {
    aspect: options.aspect,
    yawRad: options.yawRad,
    margin: clamp(options.framingMargin ?? 4 * tileSize, 0, worldSize),
  };
  // A saved wide zoom can leave less than the preferred padding at the exact final pose.
  // Still exclude rival starts during the approach even if that padding isn't possible.
  while (framing.margin > 0 && !frameExcludesPoints(defaultPose.x, defaultPose.z, endH, enemyPoints, framing)) {
    framing.margin = framing.margin > 0.5 ? framing.margin * 0.5 : 0;
  }
  const fits = (h: number) => {
    approach.from.height = h;
    for (let i = 0; i <= 24; i++) {
      const p = sampleApproach(approach, lerp(approach.start, approach.end, i / 24));
      if (!frameExcludesPoints(p.x, p.z, p.height, enemyPoints, framing)) return false;
    }
    return true;
  };
  if (enemyPoints.length && !fits(holdH)) {
    let lo = minH;
    let hi = holdH;
    for (let iter = 0; iter < 12; iter++) {
      const mid = (lo + hi) * 0.5;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    // Some tightly grouped co-op starts are already in the player's final view.
    approach.from.height = fits(lo) ? lo : Math.min(endH, holdH);
  }

  // Keep stage markers for tools. The moving frames are evaluated analytically between holds.
  const keyframes: CameraPathKeyframe[] = [
    { ...approach.from, time: 0, ease: 'hold', label: 'hold' },
    { ...approach.from, time: approach.start, ease: 'hold', label: 'hold' },
    { ...sampleApproach(approach, 4 * timeScale), time: 4 * timeScale, label: 'highway' },
    { ...sampleApproach(approach, 7.5 * timeScale), time: 7.5 * timeScale, label: 'landmark' },
    { ...approach.to, time: approach.end, label: 'settle' },
    { ...approach.to, time: totalDur, ease: 'hold', label: 'unlock' },
  ];
  const waypoints: Array<[number, number]> = [holdPos, control, [defaultPose.x, defaultPose.z]];

  // Road the wave of lights travels along: the chosen road, far end first, finishing at the base
  const wavePath: Array<[number, number]> = safePolyline.map((p) => [p[0], p[1]] as [number, number]);
  const lastRoad = wavePath[wavePath.length - 1];
  if (!lastRoad || Math.hypot(lastRoad[0] - defaultPose.x, lastRoad[1] - defaultPose.z) > 1) {
    wavePath.push([defaultPose.x, defaultPose.z]);
  }

  return {
    keyframes,
    durationSec: totalDur,
    fixedPitchDeg: CAMERA_PATH_FIXED_PITCH_DEG,
    waypoints,
    approach,
    wavePath,
  };
}

/**
 * Build a render-only camera tour path across `exploredPlaces` and return cleanly
 * to the exact `returnPose` (position & height), with fixed 48° pitch.
 */
export function buildPlaceTourPath(
  worldGraph: WorldGraph | null | undefined,
  exploredPlaces: ReadonlyArray<ExploredPlaceInput>,
  returnPose: CameraPose,
  options: PlaceTourPathOptions = {}
): CameraPath {
  const tileSize = options.tileSize ?? TILE_SIZE;
  const mapSize = options.mapSize ?? MAP_SIZE;
  const worldSize = mapSize * tileSize;
  const hopDurBase = Math.max(0.4, options.hopDurationSec ?? 1.6);
  const dwellSec = Math.max(0, options.dwellSec ?? 0.45);
  const minH = CAMERA_DEFAULTS.minHeight;
  const maxH = CAMERA_DEFAULTS.maxHeight;
  const tourH = clamp(options.tourHeight ?? Math.max(returnPose.height, CAMERA_DEFAULTS.defaultHeight + 8), minH, maxH);

  const places = Array.isArray(worldGraph?.places) ? worldGraph!.places : [];
  const byName = new Map<string, Place>();
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p && typeof p.name === 'string') {
      const key = normalizeName(p.name);
      if (key && !byName.has(key)) byName.set(key, p);
    }
  }

  const targets: Array<{ x: number; z: number; name: string }> = [];
  for (let i = 0; i < exploredPlaces.length; i++) {
    const item = exploredPlaces[i];
    let resolved: { x: number; z: number; name: string } | null = null;
    if (typeof item === 'string') {
      const matched = byName.get(normalizeName(item));
      if (matched) {
        const [wx, wz] = tileToWorld(matched.tx, matched.tz, tileSize);
        resolved = { x: wx, z: wz, name: matched.name };
      }
    } else if (item && typeof item === 'object') {
      const obj = item as WorldOrTilePoint;
      if (typeof obj.x === 'number' && Number.isFinite(obj.x) && typeof obj.z === 'number' && Number.isFinite(obj.z)) {
        resolved = { x: obj.x, z: obj.z, name: obj.name || `Place ${i + 1}` };
      } else if (
        typeof obj.tx === 'number' &&
        Number.isFinite(obj.tx) &&
        typeof obj.tz === 'number' &&
        Number.isFinite(obj.tz)
      ) {
        const [wx, wz] = tileToWorld(obj.tx, obj.tz, tileSize);
        resolved = { x: wx, z: wz, name: obj.name || `Place ${i + 1}` };
      } else if (typeof obj.name === 'string') {
        const matched = byName.get(normalizeName(obj.name));
        if (matched) {
          const [wx, wz] = tileToWorld(matched.tx, matched.tz, tileSize);
          resolved = { x: wx, z: wz, name: matched.name };
        }
      }
    }

    if (!resolved) continue;
    const clampedX = clamp(resolved.x, 8, worldSize - 8);
    const clampedZ = clamp(resolved.z, 8, worldSize - 8);
    const prev = targets[targets.length - 1];
    if (!prev || Math.hypot(clampedX - prev.x, clampedZ - prev.z) > 0.5) {
      targets.push({ x: clampedX, z: clampedZ, name: resolved.name });
    }
  }

  const keyframes: CameraPathKeyframe[] = [
    {
      x: returnPose.x,
      z: returnPose.z,
      height: returnPose.height,
      time: 0,
      ease: 'hold',
      label: 'start',
    },
  ];
  const waypoints: Array<[number, number]> = [[returnPose.x, returnPose.z]];

  if (targets.length === 0) {
    keyframes.push({
      x: returnPose.x,
      z: returnPose.z,
      height: returnPose.height,
      time: 0.01,
      ease: 'hold',
      label: 'return',
    });
    return {
      keyframes,
      durationSec: 0.01,
      fixedPitchDeg: CAMERA_PATH_FIXED_PITCH_DEG,
      waypoints,
    };
  }

  let cursorTime = 0;
  let prevX = returnPose.x;
  let prevZ = returnPose.z;

  for (let i = 0; i < targets.length; i++) {
    const tgt = targets[i];
    const dist = Math.hypot(tgt.x - prevX, tgt.z - prevZ);
    const hopDur = clamp(hopDurBase * (0.75 + dist / 160), 0.7, 2.8);
    cursorTime += hopDur;
    keyframes.push({
      x: tgt.x,
      z: tgt.z,
      height: tourH,
      time: cursorTime,
      ease: 'easeInOutCubic',
      label: `place:${tgt.name}`,
    });
    waypoints.push([tgt.x, tgt.z]);
    if (dwellSec > 0) {
      cursorTime += dwellSec;
      keyframes.push({
        x: tgt.x,
        z: tgt.z,
        height: tourH,
        time: cursorTime,
        ease: 'hold',
        label: `place:${tgt.name}`,
      });
    }
    prevX = tgt.x;
    prevZ = tgt.z;
  }

  const returnDist = Math.hypot(returnPose.x - prevX, returnPose.z - prevZ);
  const returnDur = clamp(hopDurBase * (0.75 + returnDist / 160), 0.7, 2.6);
  cursorTime += returnDur;
  keyframes.push({
    x: returnPose.x,
    z: returnPose.z,
    height: returnPose.height,
    time: cursorTime,
    ease: 'easeInOutCubic',
    label: 'return',
  });
  waypoints.push([returnPose.x, returnPose.z]);

  return {
    keyframes,
    durationSec: cursorTime,
    fixedPitchDeg: CAMERA_PATH_FIXED_PITCH_DEG,
    waypoints,
  };
}
