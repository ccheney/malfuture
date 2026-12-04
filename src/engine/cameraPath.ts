/**
 * Render-only Camera Path & Keyframe Interpolation System (#103).
 *
 * Purely reads `worldGraph` data to construct eased position+height camera paths
 * with fixed 48° pitch (`CAMERA_DEFAULTS.pitchDeg`). Never mutates simulation state,
 * never explores fog, and always terminates on the exact target/return pose without
 * altering a saved zoom.
 */

import { CAMERA_DEFAULTS, type RTSCamera } from './camera.js';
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

/**
 * Apply a sampled camera path pose onto an `RTSCamera` while keeping the fixed 48° pitch.
 */
export function applyCameraPathPose(camera: RTSCamera, pose: CameraPose): void {
  camera.pitch = CAMERA_PATH_FIXED_PITCH_DEG * DEG2RAD;
  camera.targetX = pose.x;
  camera.goalTargetX = pose.x;
  camera.targetZ = pose.z;
  camera.goalTargetZ = pose.z;
  camera.height = pose.height;
  camera.goalHeight = pose.height;
  camera.updateMatrices();
}

function findPlayerBasePlace(
  places: ReadonlyArray<Place>,
  spawnWorldX: number,
  spawnWorldZ: number,
  tileSize: number
): Place | null {
  let bestBase: Place | null = null;
  let bestBaseD2 = Infinity;
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p.kind !== 'base') continue;
    const [px, pz] = tileToWorld(p.tx, p.tz, tileSize);
    const d2 = (px - spawnWorldX) ** 2 + (pz - spawnWorldZ) ** 2;
    if (d2 < bestBaseD2) {
      bestBaseD2 = d2;
      bestBase = p;
    }
  }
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
  const holdH = clamp(Math.max(maxH, endH), minH, maxH);
  const midH = clamp(Math.max(endH + 14, lerp(holdH, endH, 0.55)), minH, holdH);
  const landmarkH = clamp(lerp(midH, endH, 0.45), minH, holdH);
  const settleApproachH = clamp(lerp(midH, endH, 0.8), minH, holdH);

  const places = Array.isArray(worldGraph?.places) ? worldGraph!.places : [];
  const links = Array.isArray(worldGraph?.links) ? worldGraph!.links : [];
  const placesById = new Map<number, Place>();
  for (let i = 0; i < places.length; i++) {
    placesById.set(places[i].id, places[i]);
  }

  // Collect enemy base locations so every intermediate keyframe stays strictly on the player's side
  const enemyPoints: Array<{ x: number; z: number }> = [];
  const enemyMinSep = 16 * tileSize;
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p.kind !== 'base') continue;
    const [px, pz] = tileToWorld(p.tx, p.tz, tileSize);
    if (Math.hypot(px - spawnWorld.x, pz - spawnWorld.z) > enemyMinSep) {
      enemyPoints.push({ x: px, z: pz });
    }
  }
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
  if (safePolyline.length < 2) {
    const fallbackStart = clampToPlayerSide(lerp(centerX, spawnWorld.x, 0.35), lerp(centerZ, spawnWorld.z, 0.35));
    const fallbackMid = clampToPlayerSide(lerp(centerX, spawnWorld.x, 0.72), lerp(centerZ, spawnWorld.z, 0.72));
    safePolyline.length = 0;
    safePolyline.push(fallbackStart, fallbackMid, [
      clamp(spawnWorld.x, margin, worldSize - margin),
      clamp(spawnWorld.z, margin, worldSize - margin),
    ]);
  }

  // 0..1s: Hold between map centre and player's start (strictly on player's side)
  const centerBias = clampToPlayerSide(lerp(centerX, spawnWorld.x, 0.3), lerp(centerZ, spawnWorld.z, 0.3));
  const roadFar = safePolyline[0];
  const holdPos = clampToPlayerSide(lerp(centerBias[0], roadFar[0], 0.45), lerp(centerBias[1], roadFar[1], 0.45));

  // 1..4s: Glide along the highway link toward the player's base
  const hwMid = clampToPlayerSide(...samplePolylineAt(safePolyline, 0.42));
  const hwNear = clampToPlayerSide(...samplePolylineAt(safePolyline, 0.82));

  // 4..7.5s: Pass nearest decoration landmark on the player's side (or base-side district/junction fallback)
  let landmarkPt: [number, number] | null = null;
  if (options.landmark) {
    const resolvedLm = resolveWorldPoint(options.landmark, tileSize, NaN, NaN);
    if (
      Number.isFinite(resolvedLm.x) &&
      Number.isFinite(resolvedLm.z) &&
      isPlayerSidePoint(resolvedLm.x, resolvedLm.z)
    ) {
      landmarkPt = clampToPlayerSide(resolvedLm.x, resolvedLm.z);
    }
  }
  if (!landmarkPt) {
    // Only consider non-rule district/junction places on the player's side when no explicit landmark is provided
    let bestD = Infinity;
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (p.kind !== 'district' && p.kind !== 'junction') continue;
      const [px, pz] = tileToWorld(p.tx, p.tz, tileSize);
      if (!isPlayerSidePoint(px, pz)) continue;
      const d = Math.hypot(px - spawnWorld.x, pz - spawnWorld.z);
      if (d > 8 && d < bestD) {
        bestD = d;
        landmarkPt = [px, pz];
      }
    }
  }
  const passPos: [number, number] = landmarkPt
    ? clampToPlayerSide(lerp(landmarkPt[0], spawnWorld.x, 0.25), lerp(landmarkPt[1], spawnWorld.z, 0.25))
    : clampToPlayerSide(lerp(hwNear[0], spawnWorld.x, 0.45), lerp(hwNear[1], spawnWorld.z, 0.45));
  const postLandmarkPos = clampToPlayerSide(
    lerp(passPos[0], defaultPose.x, 0.65),
    lerp(passPos[1], defaultPose.z, 0.65)
  );

  // 7.5..9s settle -> 9..10s hold on exact defaultPose (preserving saved zoom)
  const keyframes: CameraPathKeyframe[] = [
    { x: holdPos[0], z: holdPos[1], height: holdH, time: 0.0 * timeScale, ease: 'hold', label: 'hold' },
    { x: holdPos[0], z: holdPos[1], height: holdH, time: 1.0 * timeScale, ease: 'hold', label: 'hold' },
    {
      x: hwMid[0],
      z: hwMid[1],
      height: lerp(holdH, midH, 0.45),
      time: 2.5 * timeScale,
      ease: 'easeInOutCubic',
      label: 'highway',
    },
    { x: hwNear[0], z: hwNear[1], height: midH, time: 4.0 * timeScale, ease: 'easeInOutCubic', label: 'highway' },
    {
      x: passPos[0],
      z: passPos[1],
      height: landmarkH,
      time: 5.75 * timeScale,
      ease: 'easeInOutCubic',
      label: 'landmark',
    },
    {
      x: postLandmarkPos[0],
      z: postLandmarkPos[1],
      height: settleApproachH,
      time: 7.5 * timeScale,
      ease: 'easeInOutCubic',
      label: 'landmark',
    },
    {
      x: defaultPose.x,
      z: defaultPose.z,
      height: defaultPose.height,
      time: 9.0 * timeScale,
      ease: 'easeOutCubic',
      label: 'settle',
    },
    {
      x: defaultPose.x,
      z: defaultPose.z,
      height: defaultPose.height,
      time: 10.0 * timeScale,
      ease: 'hold',
      label: 'unlock',
    },
  ];

  const waypoints: Array<[number, number]> = [
    holdPos,
    hwMid,
    hwNear,
    passPos,
    postLandmarkPos,
    [defaultPose.x, defaultPose.z],
  ];

  return {
    keyframes,
    durationSec: totalDur,
    fixedPitchDeg: CAMERA_PATH_FIXED_PITCH_DEG,
    waypoints,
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
