/**
 * Pillar 4 — World Mechanics (WorldMechanics)
 * Standalone simulation module for:
 *  1. 4 Sapper-capturable Neutral Tech Landmarks (overwatch_spire, nano_gantry, skydrop_pad, geo_reactor)
 *  2. Maglev Freight Route & Capturable Waystations
 *  3. Destructible & Repairable Holo-Bridges
 *  4. Garrisonable Urban Strongpoints
 *  5. High-Ground Combat & Sight Bonus helper
 *  6. Sacred Resonator 3-Spire King-of-the-Hill Victory (360s)
 *  7. Collapsible Urban Chokepoints
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerpAngle } from '../engine/math.js';
import { GARRISON_TYPES, TECH_LANDMARKS, isNewSceneRuleItem } from './expansionConfig.js';
import { clearFogMemory } from './fogMemory.js';
import { tunnelCrossSectionTiles } from './map/crossings.js';
import type { CrossingKind, Link, SimulationLike, TeamState, UnitState } from './types.js';

export const SKYDROP_COOLDOWN = 90.0;
export const SACRED_VICTORY_DURATION = 360.0;
export const HIGH_GROUND_MIN_ELEV = 1.1;
export const MAX_GARRISON_OCCUPANTS = 4;

export interface WorldPosInput {
  id?: number | string;
  type?: string;
  kind?: CrossingKind;
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  cx?: number;
  cz?: number;
  axis?: string;
  length?: number;
  tiles?: Array<number | { tx: number; tz: number }>;
  kioskTx?: number;
  kioskTz?: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
  yaw?: number;
  hp?: number;
  maxOccupants?: number;
}

export interface TileSpanEntry {
  tx: number;
  tz: number;
  idx: number;
  prevWalk: number;
}

export interface TechLandmark {
  id: number | string;
  type: string;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  animPhase: number;
}

export interface MaglevTrainCar {
  x: number;
  z: number;
  yaw: number;
}

export interface MaglevTrain {
  x: number;
  y: number;
  z: number;
  prevX?: number;
  prevZ?: number;
  yaw: number;
  segIdx: number;
  segT: number;
  arcDist?: number;
  dockTimer?: number;
  dockedStationId?: number | string;
  speed: number;
  hp: number;
  maxHp: number;
  state: string;
  derailTimer: number;
  cargoRemaining: number;
  hitFlash: number;
  cars?: MaglevTrainCar[];
}

export interface MaglevWaystation {
  id: number | string;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  arcDist?: number;
  yaw?: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  passCooldown: number;
}

export interface MaglevCargoDrop {
  id: number;
  x: number;
  y: number;
  z: number;
  alloy: number;
  collected: boolean;
}

export interface FilletedPathPoint {
  x: number;
  z: number;
  yaw: number;
  cumDist: number;
}

export interface FilletedClosedPath {
  points: FilletedPathPoint[];
  totalLen: number;
}

export interface MaglevState {
  active: boolean;
  waypoints: Array<{ x: number; z: number }>;
  spline?: FilletedClosedPath;
  waystations: MaglevWaystation[];
  train: MaglevTrain;
  cargoDrops: MaglevCargoDrop[];
}

export interface BridgeEntry {
  id: number | string;
  kind: CrossingKind;
  tx: number;
  tz: number;
  length: number;
  axis: 'x' | 'z' | 'diag';
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
  yaw: number;
  x: number;
  y: number;
  z: number;
  kioskTx: number;
  kioskTz: number;
  kioskX: number;
  kioskZ: number;
  state: string;
  hp: number;
  maxHp: number;
  holoTeam: number;
  holoTimer?: number;
  holoActive?: boolean;
  tiles: TileSpanEntry[];
}

export interface GarrisonOccupant {
  id: number;
  type: string;
  team: number;
  hp: number;
  maxHp: number;
  kills: number;
  vetRank: number;
  yaw: number;
}

export interface GarrisonEntry {
  id: number | string;
  type?: string;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  owner: number;
  hp: number;
  maxHp: number;
  maxOccupants?: number;
  armor?: number;
  destroyed: boolean;
  occupants: GarrisonOccupant[];
  occupantCount?: number;
  cooldown: number;
  turretYaw: number;
  radius: number;
}

export interface SacredSite {
  id: number | string;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
}

export interface SacredVictoryState {
  active: boolean;
  alliance: number;
  team: number;
  timeLeft: number;
  duration: number;
}

export interface CollapsibleChoke {
  id: number | string;
  kind: CrossingKind;
  type?: string;
  tx: number;
  tz: number;
  axis: 'x' | 'z';
  length: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  debrisHp: number;
  debrisMaxHp: number;
  clearTimer: number;
  state: string;
  tiles: TileSpanEntry[];
}

export interface WorldMechanicsSimLike extends Omit<SimulationLike, 'map' | 'fog' | 'caches'> {
  victoryReason?: string | null;
  mutators?: { bridges?: boolean; sacredVictory?: boolean; sceneRules?: boolean; [key: string]: unknown };
  map?: NonNullable<SimulationLike['map']> & {
    walkGrid?: Uint8Array;
    buildGrid?: Uint8Array;
    techLandmarks?: WorldPosInput[];
    maglevRoute?: Array<WorldPosInput | [number, number]>;
    waystations?: WorldPosInput[];
    bridges?: WorldPosInput[];
    viaducts?: WorldPosInput[];
    tunnels?: WorldPosInput[];
    garrisons?: WorldPosInput[];
    sacredSites?: WorldPosInput[];
    collapsibleChokes?: WorldPosInput[];
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  };
  pathfinder?: {
    isWorldWalkable?: (wx: number, wz: number, alliance?: number) => boolean;
    findNearestWalkable?: (
      tx: number,
      tz: number,
      maxRadius?: number,
      px?: number,
      pz?: number,
      alliance?: number
    ) => { tx: number; tz: number } | null;
    invalidateReachabilityCache?: () => void;
  } | null;
  fog?:
    | (NonNullable<SimulationLike['fog']> & {
        revealCircle?: (cx: number, cz: number, r: number) => void;
      })
    | null;
  teamFogs?: Array<{ revealCircle?: (cx: number, cz: number, r: number) => void } | null>;
  caches?: { spawnAlloyCache?: (x: number, z: number, amount?: number) => unknown } | null;
  popups?: Array<Record<string, unknown>>;
  beams?: Array<Record<string, unknown>>;
  teams?: TeamState[];
  units?: UnitState[];
  unitById?: Map<number, UnitState>;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  _getAlliance?: (team: number) => number;
  recalculateEconomy?: () => void;
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  _emitAudioEvent?: (ev: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  pushAlert?: (kind: string, message: string, x: number, z: number, team: number) => void;
  pushAlertPing?: (
    kind: string,
    x: number,
    z: number,
    label: string,
    cue?: string | null,
    duration?: number
  ) => unknown;
  spawnUnit?: (team: number, type: string, x: number, z: number, yaw?: number) => UnitState | null;
  _recalcUnitStats?: (unit: UnitState) => void;
  stats?: Array<{ unitsBuilt?: number; [key: string]: unknown }>;
  damageUnit?: (unit: UnitState, dmg: number, source: unknown, opts?: Record<string, unknown>) => void;
  depositCredits?: (team: number, amount: number, x?: number, z?: number) => number;
  depositAlloy?: (team: number, amount: number, opts?: Record<string, unknown>) => number;
}

function resolvePos(
  sim: WorldMechanicsSimLike | null | undefined,
  pt: WorldPosInput | [number, number] | null | undefined
): { x: number; z: number } | null {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const a = Number(pt[0]);
    const b = Number(pt[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (a < MAP_SIZE && b < MAP_SIZE && typeof sim?.map?.tileToWorld === 'function') {
      const w = sim.map.tileToWorld(a, b);
      return { x: clamp(w.x, TILE_SIZE, WORLD_SIZE - TILE_SIZE), z: clamp(w.z, TILE_SIZE, WORLD_SIZE - TILE_SIZE) };
    }
    return { x: clamp(a, TILE_SIZE, WORLD_SIZE - TILE_SIZE), z: clamp(b, TILE_SIZE, WORLD_SIZE - TILE_SIZE) };
  }
  const obj = pt as WorldPosInput;
  let x: number;
  let z: number;
  if (typeof obj.wx === 'number' && Number.isFinite(obj.wx) && typeof obj.wz === 'number' && Number.isFinite(obj.wz)) {
    x = obj.wx;
    z = obj.wz;
  } else if (
    typeof obj.x === 'number' &&
    Number.isFinite(obj.x) &&
    typeof obj.z === 'number' &&
    Number.isFinite(obj.z) &&
    obj.tx === undefined
  ) {
    x = obj.x;
    z = obj.z;
  } else if (
    typeof obj.tx === 'number' &&
    Number.isFinite(obj.tx) &&
    typeof obj.tz === 'number' &&
    Number.isFinite(obj.tz)
  ) {
    if (typeof sim?.map?.tileToWorld === 'function') {
      const w = sim.map.tileToWorld(obj.tx, obj.tz);
      x = w.x;
      z = w.z;
    } else {
      x = (obj.tx + 0.5) * TILE_SIZE;
      z = (obj.tz + 0.5) * TILE_SIZE;
    }
  } else {
    return null;
  }
  return {
    x: clamp(x, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    z: clamp(z, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
  };
}

function getGroundY(sim: WorldMechanicsSimLike | null | undefined, x: number, z: number): number {
  if (typeof sim?.map?.getHeightAtWorld === 'function') {
    const y = sim.map.getHeightAtWorld(x, z);
    return Number.isFinite(y) ? y : 0;
  }
  return 0;
}

export function buildFilletedMaglevPath(
  rawPoints: ReadonlyArray<{ x: number; z: number }>,
  cornerRadius = 8.0,
  arcSteps = 8
): FilletedClosedPath {
  const n = rawPoints.length;
  if (n < 2) return { points: [], totalLen: 0 };

  const clean: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < n; i++) {
    const p = rawPoints[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 0.5) {
      clean.push({ x: p.x, z: p.z });
    }
  }
  if (
    clean.length > 2 &&
    Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].z - clean[clean.length - 1].z) < 0.5
  ) {
    clean.pop();
  }
  const m = clean.length;
  if (m < 2) return { points: [], totalLen: 0 };

  const rawVerts: Array<{ x: number; z: number }> = [];
  if (m === 2) {
    rawVerts.push(clean[0], clean[1]);
  } else {
    for (let i = 0; i < m; i++) {
      const prev = clean[(i - 1 + m) % m];
      const curr = clean[i];
      const next = clean[(i + 1) % m];
      const inDx = prev.x - curr.x;
      const inDz = prev.z - curr.z;
      const outDx = next.x - curr.x;
      const outDz = next.z - curr.z;
      const lenIn = Math.hypot(inDx, inDz);
      const lenOut = Math.hypot(outDx, outDz);
      if (lenIn < 1e-3 || lenOut < 1e-3) {
        rawVerts.push({ x: curr.x, z: curr.z });
        continue;
      }
      const uInX = inDx / lenIn;
      const uInZ = inDz / lenIn;
      const uOutX = outDx / lenOut;
      const uOutZ = outDz / lenOut;
      const dot = clamp(-(uInX * uOutX + uInZ * uOutZ), -1, 1);
      // Skip fillet if practically collinear
      if (dot > 0.996) {
        rawVerts.push({ x: curr.x, z: curr.z });
        continue;
      }
      const r = Math.min(cornerRadius, lenIn * 0.42, lenOut * 0.42);
      const pInX = curr.x + uInX * r;
      const pInZ = curr.z + uInZ * r;
      const pOutX = curr.x + uOutX * r;
      const pOutZ = curr.z + uOutZ * r;
      const steps = Math.max(3, arcSteps);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        const bx = omt * omt * pInX + 2 * omt * t * curr.x + t * t * pOutX;
        const bz = omt * omt * pInZ + 2 * omt * t * curr.z + t * t * pOutZ;
        const last = rawVerts[rawVerts.length - 1];
        if (!last || Math.hypot(bx - last.x, bz - last.z) > 0.15) {
          rawVerts.push({ x: bx, z: bz });
        }
      }
    }
  }

  const k = rawVerts.length;
  if (k < 2) return { points: [], totalLen: 0 };

  const points: FilletedPathPoint[] = [];
  let cumDist = 0;
  for (let i = 0; i < k; i++) {
    const a = rawVerts[i];
    const b = rawVerts[(i + 1) % k];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = segLen > 1e-4 ? Math.atan2(b.x - a.x, b.z - a.z) : 0;
    points.push({ x: a.x, z: a.z, yaw, cumDist });
    cumDist += segLen;
  }

  return { points, totalLen: Math.max(0.01, cumDist) };
}

export function sampleClosedPath(
  path: FilletedClosedPath | null | undefined,
  dist: number,
  out?: { x: number; z: number; yaw: number }
): { x: number; z: number; yaw: number } {
  const pts = path?.points;
  const total = path?.totalLen || 0;
  if (!pts || pts.length === 0 || total <= 0) {
    if (out) {
      out.x = WORLD_SIZE * 0.5;
      out.z = WORLD_SIZE * 0.5;
      out.yaw = 0;
      return out;
    }
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5, yaw: 0 };
  }
  if (pts.length === 1) {
    if (out) {
      out.x = pts[0].x;
      out.z = pts[0].z;
      out.yaw = pts[0].yaw;
      return out;
    }
    return { x: pts[0].x, z: pts[0].z, yaw: pts[0].yaw };
  }

  const d = ((dist % total) + total) % total;
  const n = pts.length;
  let idx = n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].cumDist <= d) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const a = pts[idx];
  const b = pts[(idx + 1) % n];
  const nextDist = idx === n - 1 ? total : b.cumDist;
  const segLen = Math.max(1e-4, nextDist - a.cumDist);
  const t = clamp((d - a.cumDist) / segLen, 0, 1);
  const x = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  if (out) {
    out.x = x;
    out.z = z;
    out.yaw = yaw;
    return out;
  }
  return { x, z, yaw };
}

const _leadSampleScratch = { x: 0, z: 0, yaw: 0 };
const FLAT_HIGH_GROUND_BONUS = Object.freeze({
  hasHighGround: false,
  rangeMult: 1.0,
  damageMult: 1.0,
  sightBonus: 0,
  elevDiff: 0,
});

const _bridgeObbCache = new WeakMap<
  ReadonlyArray<Record<string, any>>,
  { mask: number; len: number; obbs: BridgeObb[] }
>();

export interface BridgeObb {
  cx: number;
  cz: number;
  dx: number;
  dz: number;
  px: number;
  pz: number;
  halfLen: number;
  halfWid: number;
  deckY: number;
}

export function getBridgeObbList(bridges: ReadonlyArray<Record<string, any>> | undefined | null): BridgeObb[] {
  if (!Array.isArray(bridges) || bridges.length === 0) return [];
  const len = bridges.length;
  let mask = 0;
  for (let i = 0; i < len; i++) {
    const br = bridges[i];
    if (br && br.state !== 'destroyed') mask |= 1 << (i & 30);
  }
  const cached = _bridgeObbCache.get(bridges);
  if (cached && cached.len === len && cached.mask === mask) return cached.obbs;
  const out: BridgeObb[] = [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (!br || br.state === 'destroyed') continue;
    const lenTiles = Number(br.length) || 6;
    const axis = br.axis || 'z';
    const cx =
      typeof br.x === 'number'
        ? br.x
        : typeof br.wx === 'number'
          ? br.wx
          : ((Number(br.tx) || 0) + (axis === 'x' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
    const cz =
      typeof br.z === 'number'
        ? br.z
        : typeof br.wz === 'number'
          ? br.wz
          : ((Number(br.tz) || 0) + (axis === 'z' ? lenTiles * 0.5 : 0.5)) * TILE_SIZE;
    const yaw = typeof br.yaw === 'number' && Number.isFinite(br.yaw) ? br.yaw : axis === 'x' ? Math.PI * 0.5 : 0;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    out.push({
      cx,
      cz,
      dx,
      dz,
      px: Math.cos(yaw),
      pz: -Math.sin(yaw),
      halfLen: lenTiles * TILE_SIZE * 0.5 + 1.8,
      halfWid: 3.4,
      deckY: typeof br.y === 'number' && Number.isFinite(br.y) ? br.y : 0.22,
    });
  }
  _bridgeObbCache.set(bridges, { mask, len, obbs: out });
  return out;
}

export function distanceToBridgeObb(wx: number, wz: number, obb: BridgeObb, padLong = 0, padLat = 0): number {
  const vx = wx - obb.cx;
  const vz = wz - obb.cz;
  const along = Math.abs(vx * obb.dx + vz * obb.dz) - (obb.halfLen + padLong);
  const perp = Math.abs(vx * obb.px + vz * obb.pz) - (obb.halfWid + padLat);
  const ox = Math.max(along, 0);
  const oz = Math.max(perp, 0);
  return Math.hypot(ox, oz);
}

export function computeMaglevBridgeClearanceY(
  sim: WorldMechanicsSimLike | Record<string, any> | null | undefined,
  wx: number,
  wz: number,
  baseY: number
): number {
  const s = sim as Record<string, any> | null | undefined;
  const bridges = s?.worldMechanics?.bridges || s?.bridges || s?.map?.bridges;
  const obbs = getBridgeObbList(bridges);
  if (obbs.length === 0) return baseY;
  let y = baseY;
  const rampRange = 11.0;
  for (let i = 0; i < obbs.length; i++) {
    const obb = obbs[i];
    const dist = distanceToBridgeObb(wx, wz, obb, 1.5, 2.2);
    if (dist < rampRange) {
      const t = 0.5 + 0.5 * Math.cos((dist / rampRange) * Math.PI);
      const overY = Math.max(baseY, obb.deckY + 6.9) * t + baseY * (1 - t);
      if (overY > y) y = overY;
    }
  }
  return y;
}

function normalizeTileList(
  sim: WorldMechanicsSimLike | null | undefined,
  rawTiles: Array<number | { tx: number; tz: number }> | undefined,
  fallbackTx: number,
  fallbackTz: number,
  length = 4,
  axis: 'x' | 'z' = 'x',
  halfWidth = 1
): TileSpanEntry[] {
  const out: TileSpanEntry[] = [];
  const seen = new Set<number>();
  const pushTile = (tx: number, tz: number) => {
    if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) return;
    const idx = tz * MAP_SIZE + tx;
    if (seen.has(idx)) return;
    seen.add(idx);
    out.push({ tx, tz, idx, prevWalk: sim?.map?.walkGrid ? sim.map.walkGrid[idx] : 1 });
  };

  if (Array.isArray(rawTiles) && rawTiles.length > 0) {
    for (let i = 0; i < rawTiles.length; i++) {
      const t = rawTiles[i];
      if (typeof t === 'number') {
        const tx = t % MAP_SIZE;
        const tz = (t - tx) / MAP_SIZE;
        pushTile(tx, tz);
      } else if (t && Number.isFinite(t.tx) && Number.isFinite(t.tz)) {
        pushTile(t.tx, t.tz);
      }
    }
    return out;
  }

  const halfLen = Math.max(1, Math.floor(length * 0.5));
  for (let l = -halfLen; l <= halfLen; l++) {
    for (let w = -halfWidth; w <= halfWidth; w++) {
      const tx = axis === 'z' ? fallbackTx + w : fallbackTx + l;
      const tz = axis === 'z' ? fallbackTz + l : fallbackTz + w;
      pushTile(tx, tz);
    }
  }
  return out;
}

function findSafeWalkableSpot(
  sim: WorldMechanicsSimLike | null | undefined,
  wx: number,
  wz: number,
  maxRadius = 6
): { x: number; z: number } {
  const cx = clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
  const cz = clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
  if (!sim?.pathfinder || sim.pathfinder.isWorldWalkable?.(cx, cz, -1)) {
    return { x: cx, z: cz };
  }
  if (sim?.map?.worldToTile && sim?.pathfinder?.findNearestWalkable && sim?.map?.tileToWorld) {
    const t = sim.map.worldToTile(cx, cz);
    const safe = sim.pathfinder.findNearestWalkable(t.tx, t.tz, maxRadius, t.tx, t.tz, -1);
    if (safe) {
      const w = sim.map.tileToWorld(safe.tx, safe.tz);
      return { x: w.x, z: w.z };
    }
  }
  return { x: cx, z: cz };
}

/**
 * Whether a unit holds or contests a capture point (tech landmark, maglev waystation, sacred resonator).
 * Only armed ground units count: harvesters, salvage crawlers, MCVs and Sappers carry no weapon in their
 * stats, so they neither start a hold nor block an enemy's. Sappers keep their instant landmark capture.
 */
function holdsCapturePoint(u: UnitState | null | undefined): u is UnitState {
  return Boolean(u && u.hp > 0 && u.team >= 0 && !u.flying && !u.garrisonedIn && u.weapon);
}

export class WorldMechanics {
  sim: WorldMechanicsSimLike;
  techLandmarks: TechLandmark[];
  skydropCooldowns: Record<string | number, number>;
  maglev: MaglevState;
  bridges: BridgeEntry[];
  garrisons: GarrisonEntry[];
  sacredSites: SacredSite[];
  sacredVictory: SacredVictoryState;
  collapsibleChokes: CollapsibleChoke[];
  private _initiallySeveredLinkIds: Set<number>;
  _netVer: number;

  constructor(sim: WorldMechanicsSimLike) {
    this.sim = sim;
    clearFogMemory(sim);
    this._netVer = 1;
    this.techLandmarks = [];
    this.skydropCooldowns = {};
    this.maglev = {
      active: false,
      waypoints: [],
      spline: { points: [], totalLen: 0 },
      waystations: [],
      train: {
        x: WORLD_SIZE * 0.5,
        y: 1.0,
        z: WORLD_SIZE * 0.5,
        prevX: WORLD_SIZE * 0.5,
        prevZ: WORLD_SIZE * 0.5,
        yaw: 0,
        segIdx: 0,
        segT: 0,
        arcDist: 0,
        dockTimer: 0,
        dockedStationId: -1,
        speed: 14.0,
        hp: 650,
        maxHp: 650,
        state: 'running',
        derailTimer: 0,
        cargoRemaining: 3,
        hitFlash: 0,
        cars: [],
      },
      cargoDrops: [],
    };
    this.bridges = [];
    this.garrisons = [];
    this.sacredSites = [];
    this.sacredVictory = {
      active: false,
      alliance: -1,
      team: -1,
      timeLeft: SACRED_VICTORY_DURATION,
      duration: SACRED_VICTORY_DURATION,
    };
    this.collapsibleChokes = [];
    this._initiallySeveredLinkIds = new Set<number>();
    const wgLinks = sim?.map?.worldGraph?.links;
    if (Array.isArray(wgLinks)) {
      for (let i = 0; i < wgLinks.length; i++) {
        if (wgLinks[i] && wgLinks[i].state === 'severed') {
          this._initiallySeveredLinkIds.add(wgLinks[i].id);
        }
      }
    }

    this._initTechLandmarks();
    this._initMaglev();
    this._initBridges();
    this._initGarrisons();
    this._initSacredSites();
    this._initCollapsibleChokes();
  }

  get maglevTrain(): MaglevTrain | null {
    return this.maglev?.active ? this.maglev.train : null;
  }

  get train(): MaglevTrain | null {
    return this.maglev?.active ? this.maglev.train : null;
  }

  get waystations(): MaglevWaystation[] {
    return this.maglev?.waystations || [];
  }

  get maglevRoute(): Array<{ x: number; z: number }> {
    return this.maglev?.waypoints || [];
  }

  _emitPopup(text: string, x: number, z: number, team = 0, color = '#3ef7ff'): void {
    if (!this.sim?.popups) return;
    this.sim.popups.push({
      text,
      x,
      y: getGroundY(this.sim, x, z) + 3.0,
      z,
      team,
      color,
      life: 1.9,
      maxLife: 1.9,
    });
  }

  _emitAudio(kind: string, data: Record<string, unknown> = {}): void {
    if (typeof this.sim?.pushAudioEvent === 'function') {
      this.sim.pushAudioEvent(kind, data);
    }
    if (typeof this.sim?._emitAudioEvent === 'function') {
      this.sim._emitAudioEvent({ kind, ...data });
    }
  }

  _initTechLandmarks(): void {
    const sim = this.sim;
    const raw = sim?.map?.techLandmarks;
    const defaults = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];

    if (Array.isArray(raw)) {
      const usedIds = new Set<number | string>();
      for (let i = 0; i < raw.length; i++) {
        const item = raw[i];
        const pos = resolvePos(sim, item);
        if (!pos) continue;
        const tile = sim?.map?.worldToTile?.(pos.x, pos.z) || {
          tx: Math.floor(pos.x / TILE_SIZE),
          tz: Math.floor(pos.z / TILE_SIZE),
        };
        const lmType = item.type || defaults[i % defaults.length];
        let lmId: number | string =
          item.id !== undefined && item.id !== null && item.id !== '' ? item.id : `${lmType}_${i}`;
        if (usedIds.has(lmId)) {
          let suffix = i;
          while (usedIds.has(`${lmType}_${suffix}`)) suffix++;
          lmId = `${lmType}_${suffix}`;
        }
        usedIds.add(lmId);
        this.techLandmarks.push({
          id: lmId,
          type: lmType,
          tx: item.tx ?? tile.tx,
          tz: item.tz ?? tile.tz,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          owner: -1,
          captureTeam: -1,
          captureProgress: 0,
          animPhase: i * 1.2,
        });
      }
      return;
    }

    // Fallback 4 landmarks around mid-map quadrants
    const mid = WORLD_SIZE * 0.5;
    const d = WORLD_SIZE * 0.18;
    const coords = [
      { type: 'overwatch_spire', x: mid - d, z: mid - d },
      { type: 'nano_gantry', x: mid + d, z: mid + d },
      { type: 'skydrop_pad', x: mid - d, z: mid + d },
      { type: 'geo_reactor', x: mid + d, z: mid - d },
    ];
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const tile = sim?.map?.worldToTile?.(c.x, c.z) || {
        tx: Math.floor(c.x / TILE_SIZE),
        tz: Math.floor(c.z / TILE_SIZE),
      };
      this.techLandmarks.push({
        id: i + 1,
        type: c.type,
        tx: tile.tx,
        tz: tile.tz,
        x: c.x,
        y: getGroundY(sim, c.x, c.z),
        z: c.z,
        owner: -1,
        captureTeam: -1,
        captureProgress: 0,
        animPhase: i * 1.2,
      });
    }
  }

  _initMaglev(): void {
    const sim = this.sim;
    const rawRoute = sim?.map?.maglevRoute;
    const rawStations = sim?.map?.waystations;

    if (Array.isArray(rawRoute) && rawRoute.length >= 2) {
      for (let i = 0; i < rawRoute.length; i++) {
        const pos = resolvePos(sim, rawRoute[i]);
        if (pos) this.maglev.waypoints.push(pos);
      }
    } else {
      // Fallback rectangular ring
      const lo = WORLD_SIZE * 0.22;
      const hi = WORLD_SIZE * 0.78;
      this.maglev.waypoints = [
        { x: lo, z: lo },
        { x: hi, z: lo },
        { x: hi, z: hi },
        { x: lo, z: hi },
      ];
    }

    if (this.maglev.waypoints.length >= 2) {
      this.maglev.active = true;
      const p0 = this.maglev.waypoints[0];
      const p1 = this.maglev.waypoints[1];
      this.maglev.train.x = p0.x;
      this.maglev.train.z = p0.z;
      this.maglev.train.y = getGroundY(sim, p0.x, p0.z) + 0.45;
      this.maglev.train.yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    }

    if (Array.isArray(rawStations)) {
      for (let i = 0; i < rawStations.length; i++) {
        const pos = resolvePos(sim, rawStations[i]);
        if (!pos) continue;
        const tile = sim?.map?.worldToTile?.(pos.x, pos.z) || {
          tx: Math.floor(pos.x / TILE_SIZE),
          tz: Math.floor(pos.z / TILE_SIZE),
        };
        this.maglev.waystations.push({
          id: rawStations[i]?.id || i + 1,
          tx: rawStations[i]?.tx ?? tile.tx,
          tz: rawStations[i]?.tz ?? tile.tz,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          owner: -1,
          captureTeam: -1,
          captureProgress: 0,
          passCooldown: 0,
        });
      }
    } else if (this.maglev.waypoints.length >= 2) {
      for (let i = 0; i < Math.min(4, this.maglev.waypoints.length); i++) {
        const wp = this.maglev.waypoints[i];
        const tile = sim?.map?.worldToTile?.(wp.x, wp.z) || {
          tx: Math.floor(wp.x / TILE_SIZE),
          tz: Math.floor(wp.z / TILE_SIZE),
        };
        this.maglev.waystations.push({
          id: i + 1,
          tx: tile.tx,
          tz: tile.tz,
          x: wp.x,
          y: getGroundY(sim, wp.x, wp.z),
          z: wp.z,
          owner: -1,
          captureTeam: -1,
          captureProgress: 0,
          passCooldown: 0,
        });
      }
    }

    this._syncMaglevSplineAndStations();
  }

  _syncMaglevSplineAndStations(): void {
    const sim = this.sim;
    if (this.maglev.waypoints.length < 2) {
      this.maglev.spline = { points: [], totalLen: 0 };
      return;
    }
    const spline = buildFilletedMaglevPath(this.maglev.waypoints, 8.0, 8);
    this.maglev.spline = spline;

    // Align waystations to nearest spline tangent & arc distance
    if (spline.points.length > 0 && spline.totalLen > 0) {
      for (let i = 0; i < this.maglev.waystations.length; i++) {
        const ws = this.maglev.waystations[i];
        let bestDistSq = Infinity;
        let bestArc = 0;
        let bestYaw = 0;
        const samples = Math.max(36, Math.ceil(spline.totalLen / 1.5));
        for (let s = 0; s < samples; s++) {
          const d = (s / samples) * spline.totalLen;
          const pt = sampleClosedPath(spline, d);
          const dsq = (pt.x - ws.x) * (pt.x - ws.x) + (pt.z - ws.z) * (pt.z - ws.z);
          if (dsq < bestDistSq) {
            bestDistSq = dsq;
            bestArc = d;
            bestYaw = pt.yaw;
          }
        }
        ws.arcDist = bestArc;
        ws.yaw = bestYaw;
      }

      const train = this.maglev.train;
      const startArc = Number.isFinite(train.arcDist) ? (train.arcDist as number) : 0;
      const lead = sampleClosedPath(spline, startArc);
      train.arcDist = startArc;
      train.x = lead.x;
      train.z = lead.z;
      train.prevX = lead.x;
      train.prevZ = lead.z;
      train.yaw = lead.yaw;
      train.y = computeMaglevBridgeClearanceY(sim, lead.x, lead.z, getGroundY(sim, lead.x, lead.z) + 1.08);
      train.cars = [sampleClosedPath(spline, startArc - 4.8), sampleClosedPath(spline, startArc - 9.6)];
    }
  }

  _initBridges(): void {
    const sim = this.sim;
    if (sim?.mutators?.bridges === false) return;
    const rawBridges = Array.isArray(sim?.map?.bridges) ? sim.map.bridges : [];
    const rawViaducts = Array.isArray(sim?.map?.viaducts) ? sim.map.viaducts : [];
    const combined: Array<{ item: WorldPosInput; defaultKind: CrossingKind }> = [
      ...rawBridges.map((item) => ({ item, defaultKind: (item?.kind || 'bridge') as CrossingKind })),
      ...rawViaducts.map((item) => ({ item, defaultKind: (item?.kind || 'viaduct') as CrossingKind })),
    ];
    if (combined.length === 0) return;

    for (let i = 0; i < combined.length; i++) {
      const b = combined[i].item;
      if (!b) continue;
      const kind: CrossingKind = b.kind || combined[i].defaultKind;
      const center = resolvePos(sim, b) || { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
      const tile = sim?.map?.worldToTile?.(center.x, center.z) || {
        tx: Math.floor(center.x / TILE_SIZE),
        tz: Math.floor(center.z / TILE_SIZE),
      };
      const tx = b.tx ?? tile.tx;
      const tz = b.tz ?? tile.tz;
      const axis: 'x' | 'z' | 'diag' = b.axis === 'z' ? 'z' : b.axis === 'diag' ? 'diag' : 'x';
      const yaw = Number.isFinite(b.yaw) ? (b.yaw as number) : axis === 'x' ? Math.PI * 0.5 : 0;
      const length = b.length || 6;
      const tiles = normalizeTileList(sim, b.tiles, tx, tz, length, axis === 'z' ? 'z' : 'x', 1);

      const kioskTx = b.kioskTx ?? (axis === 'z' ? tx : clamp(tx - Math.ceil(length * 0.5) - 1, 1, MAP_SIZE - 2));
      const kioskTz = b.kioskTz ?? (axis === 'z' ? clamp(tz - Math.ceil(length * 0.5) - 1, 1, MAP_SIZE - 2) : tz);
      const kioskPos = resolvePos(sim, { tx: kioskTx, tz: kioskTz }) || { x: center.x, z: center.z };

      const bridge: BridgeEntry = {
        id: b.id ?? i + 1,
        kind,
        tx,
        tz,
        length,
        axis,
        ax: b.ax,
        az: b.az,
        bx: b.bx,
        bz: b.bz,
        yaw,
        x: center.x,
        y: getGroundY(sim, center.x, center.z),
        z: center.z,
        kioskTx,
        kioskTz,
        kioskX: kioskPos.x,
        kioskZ: kioskPos.z,
        state: 'intact',
        hp: b.hp || 800,
        maxHp: b.hp || 800,
        holoTeam: -1,
        tiles,
      };
      this._setBridgeWalkability(bridge, true);
      this.bridges.push(bridge);
    }
  }

  _initGarrisons(): void {
    const sim = this.sim;
    const raw = sim?.map?.garrisons;
    if (!Array.isArray(raw)) return;

    for (let i = 0; i < raw.length; i++) {
      const g = raw[i];
      const pos = resolvePos(sim, g);
      if (!pos) continue;
      const tile = sim?.map?.worldToTile?.(pos.x, pos.z) || {
        tx: Math.floor(pos.x / TILE_SIZE),
        tz: Math.floor(pos.z / TILE_SIZE),
      };
      const gType = g?.type || 'garrison_strongpoint';
      const spec = GARRISON_TYPES[gType as keyof typeof GARRISON_TYPES];
      const maxOcc = g?.maxOccupants ?? spec?.maxOccupants ?? MAX_GARRISON_OCCUPANTS;
      const maxHp = g?.hp ?? spec?.hp ?? 1100;
      this.garrisons.push({
        id: g?.id ?? i + 1,
        type: gType,
        tx: g?.tx ?? tile.tx,
        tz: g?.tz ?? tile.tz,
        x: pos.x,
        y: getGroundY(sim, pos.x, pos.z),
        z: pos.z,
        owner: -1,
        hp: maxHp,
        maxHp,
        maxOccupants: maxOcc,
        armor: spec?.armor ?? 0,
        destroyed: false,
        occupants: [],
        cooldown: 0,
        turretYaw: 0,
        radius: 2.2,
      });
    }
  }

  _initSacredSites(): void {
    const sim = this.sim;
    const raw = sim?.map?.sacredSites;
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const s = raw[i];
        const pos = resolvePos(sim, s);
        if (!pos) continue;
        const tile = sim?.map?.worldToTile?.(pos.x, pos.z) || {
          tx: Math.floor(pos.x / TILE_SIZE),
          tz: Math.floor(pos.z / TILE_SIZE),
        };
        this.sacredSites.push({
          id: s?.id ?? i + 1,
          tx: s?.tx ?? tile.tx,
          tz: s?.tz ?? tile.tz,
          x: pos.x,
          y: getGroundY(sim, pos.x, pos.z),
          z: pos.z,
          owner: -1,
          captureTeam: -1,
          captureProgress: 0,
        });
      }
      return;
    }

    // Fallback 3 central spires
    const mid = WORLD_SIZE * 0.5;
    const r = 16;
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const x = mid + Math.cos(ang) * r;
      const z = mid + Math.sin(ang) * r;
      const tile = sim?.map?.worldToTile?.(x, z) || { tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) };
      this.sacredSites.push({
        id: i + 1,
        tx: tile.tx,
        tz: tile.tz,
        x,
        y: getGroundY(sim, x, z),
        z,
        owner: -1,
        captureTeam: -1,
        captureProgress: 0,
      });
    }
  }

  _initCollapsibleChokes(): void {
    const sim = this.sim;
    const rawChokes = Array.isArray(sim?.map?.collapsibleChokes) ? sim.map.collapsibleChokes : [];
    const rawTunnels = Array.isArray(sim?.map?.tunnels) ? sim.map.tunnels : [];
    const combined: Array<{ item: WorldPosInput; kind: CrossingKind; isTunnel: boolean }> = [
      ...rawChokes.map((item) => ({ item, kind: (item?.kind || 'causeway') as CrossingKind, isTunnel: false })),
      ...rawTunnels.map((item) => ({ item, kind: 'tunnel' as CrossingKind, isTunnel: true })),
    ];
    if (combined.length === 0) return;

    for (let i = 0; i < combined.length; i++) {
      const { item: c, kind, isTunnel } = combined[i];
      if (!c) continue;
      const posInput: WorldPosInput =
        isTunnel && c.tx === undefined && c.tz === undefined && c.x === undefined && c.z === undefined
          ? { ...c, tx: c.cx, tz: c.cz }
          : c;
      const pos = resolvePos(sim, posInput);
      if (!pos) continue;
      const tile = sim?.map?.worldToTile?.(pos.x, pos.z) || {
        tx: Math.floor(pos.x / TILE_SIZE),
        tz: Math.floor(pos.z / TILE_SIZE),
      };
      const tx = c.tx ?? c.cx ?? tile.tx;
      const tz = c.tz ?? c.cz ?? tile.tz;
      const axis: 'x' | 'z' =
        isTunnel && c.ax !== undefined && c.bx !== undefined && c.az !== undefined && c.bz !== undefined
          ? Math.abs(c.bx - c.ax) < Math.abs(c.bz - c.az)
            ? 'z'
            : 'x'
          : c.axis === 'z'
            ? 'z'
            : 'x';
      const length = c.length || 3;
      // A tunnel portal closes the tunnel's whole cross-section (#59), not just its centreline.
      const walkGrid = sim?.map?.walkGrid;
      const rawTiles =
        isTunnel &&
        walkGrid &&
        Array.isArray(c.tiles) &&
        c.ax !== undefined &&
        c.az !== undefined &&
        c.bx !== undefined &&
        c.bz !== undefined
          ? tunnelCrossSectionTiles(
              {
                ax: c.ax,
                az: c.az,
                bx: c.bx,
                bz: c.bz,
                tiles: c.tiles.filter((t): t is { tx: number; tz: number } => typeof t !== 'number'),
              },
              walkGrid,
              MAP_SIZE
            )
          : c.tiles;
      const tiles = normalizeTileList(sim, rawTiles, tx, tz, length, axis, 0);
      const maxHp = c.hp || (isTunnel ? 320 : 240);
      const debrisMaxHp = isTunnel ? 420 : 350;

      this.collapsibleChokes.push({
        id: c.id ?? (isTunnel ? `tunnel_${i}` : i + 1),
        kind,
        type: isTunnel ? 'tunnel_portal' : c.type || 'collapsible_gantry',
        tx,
        tz,
        axis,
        length,
        x: pos.x,
        y: getGroundY(sim, pos.x, pos.z),
        z: pos.z,
        hp: maxHp,
        maxHp,
        debrisHp: debrisMaxHp,
        debrisMaxHp,
        clearTimer: 45.0,
        state: 'intact',
        tiles,
      });
    }
  }

  // ---- 1. TECH LANDMARKS ----

  private _onLandmarkCaptured(target: TechLandmark, team: number, prevOwner: number): void {
    const lmCfg = TECH_LANDMARKS[target.type as keyof typeof TECH_LANDMARKS];
    const hasPowerBonus = lmCfg && 'powerBonus' in lmCfg && typeof lmCfg.powerBonus === 'number';
    if (hasPowerBonus || prevOwner >= 0) {
      this.sim?.recalculateEconomy?.();
    }

    const labelMap: Record<string, string> = {
      overwatch_spire: 'OVERWATCH SPIRE ONLINE (24-TILE RADAR)',
      nano_gantry: 'NANO-GANTRY ONLINE (+2.5 HP/s REPAIR)',
      skydrop_pad: 'SKYDROP PAD ONLINE (FREE PODS)',
      geo_reactor: `GEO-REACTOR ONLINE (+${TECH_LANDMARKS.geo_reactor.powerBonus} POWER)`,
      substation: `SUBSTATION ONLINE (+${TECH_LANDMARKS.substation.powerBonus} POWER)`,
      watch_post: `WATCH POST ONLINE (${TECH_LANDMARKS.watch_post.radarRadiusTiles}-TILE RADAR)`,
    };
    this._emitPopup(labelMap[target.type] || 'TECH LANDMARK CAPTURED!', target.x, target.z, team, '#3ef7ff');
    this._emitAudio('tech_captured', { x: target.x, z: target.z, team, landmarkType: target.type });
    this.sim?.pushAlert?.('capture', labelMap[target.type] || 'Tech Landmark captured!', target.x, target.z, team);
    if (this.sim?.teams?.[team]?.isWaveDirector) {
      const short = lmCfg?.short || 'TECH LANDMARK';
      this.sim.pushAlertPing?.('capture', target.x, target.z, `HOSTILE SAPPER SEIZED ${short}`, null, 6.5);
    }
  }

  captureLandmark(
    sapper: UnitState | null | undefined,
    landmarkId: number | string | null = null
  ): TechLandmark | null {
    if (!sapper || sapper.hp <= 0) return null;
    if (!(sapper.isEngineer || sapper.type === 'engineer')) return null;

    const sceneRulesOn = this.sim?.mutators?.sceneRules !== false;
    let target: TechLandmark | null = null;
    let bestDist = 4.5;
    for (let i = 0; i < this.techLandmarks.length; i++) {
      const lm = this.techLandmarks[i];
      if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) continue;
      if (landmarkId !== null && lm.id !== landmarkId) continue;
      if (lm.owner === sapper.team) continue;
      const d = Math.hypot(sapper.x - lm.x, sapper.z - lm.z);
      if (d <= bestDist) {
        bestDist = d;
        target = lm;
      }
    }
    if (!target) return null;

    const prevOwner = target.owner;
    target.owner = sapper.team;
    target.captureTeam = -1;
    target.captureProgress = 0;
    this._netVer++;
    this._onLandmarkCaptured(target, sapper.team, prevOwner);
    return target;
  }

  getTeamPowerBonus(team: number): number {
    const sceneRulesOn = this.sim?.mutators?.sceneRules !== false;
    let bonus = 0;
    for (let i = 0; i < this.techLandmarks.length; i++) {
      const lm = this.techLandmarks[i];
      if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) continue;
      if (lm.owner !== team) continue;
      const cfg = TECH_LANDMARKS[lm.type as keyof typeof TECH_LANDMARKS];
      if (cfg && 'powerBonus' in cfg && typeof cfg.powerBonus === 'number') {
        bonus += cfg.powerBonus;
      }
    }
    return bonus;
  }

  hasSkydropPad(team: number): boolean {
    return this.techLandmarks.some((lm) => lm.owner === team && lm.type === 'skydrop_pad');
  }

  triggerDropPod(team: number, wx: number, wz: number): boolean {
    if (!this.hasSkydropPad(team)) return false;
    if ((this.skydropCooldowns[team] || 0) > 0) return false;

    const pos = findSafeWalkableSpot(this.sim, wx, wz, 8);
    this.skydropCooldowns[team] = SKYDROP_COOLDOWN;
    this._netVer++;

    const spawned: unknown[] = [];
    if (typeof this.sim?.spawnUnit === 'function') {
      const squad: Array<[string, number, number]> = [
        ['droid', -1.2, -1.0],
        ['droid', 1.2, -1.0],
        ['droid', -1.2, 1.0],
        ['rocket', 1.2, 1.0],
      ];
      for (let i = 0; i < squad.length; i++) {
        const u = this.sim.spawnUnit(team, squad[i][0], pos.x + squad[i][1], pos.z + squad[i][2], 0);
        if (u) spawned.push(u);
      }
    }

    this.sim?.pushEffect?.({
      type: 'explosion',
      blastProfile: 'kinetic',
      x: pos.x,
      y: getGroundY(this.sim, pos.x, pos.z) + 0.5,
      z: pos.z,
      radius: 4.0,
      big: true,
      shake: 0.32,
      life: 0.55,
      maxLife: 0.55,
    });
    this._emitPopup('SKYDROP SQUAD!', pos.x, pos.z, team, '#3ef7ff');
    this._emitAudio('orbital_impact', { x: pos.x, z: pos.z, team });
    return spawned.length > 0;
  }

  // ---- 2. MAGLEV FREIGHT ----

  damageTrain(dmg: number, opts: { isEmp?: boolean; attacker?: { team?: number } | null } = {}): boolean {
    const train = this.maglev.train;
    if (!this.maglev.active || train.state === 'derailed') return false;
    const isEmp = Boolean(opts.isEmp);
    if (!isEmp && (!Number.isFinite(dmg) || dmg <= 0)) return false;

    train.hp = isEmp ? 0 : Math.max(0, train.hp - dmg);
    train.hitFlash = 1.0;
    this._netVer++;

    if (train.hp <= 0 || isEmp) {
      train.state = 'derailed';
      train.derailTimer = 16.0;
      this._emitPopup('MAGLEV DERAILED!', train.x, train.z, opts.attacker?.team ?? 0, '#ff9c38');
      this._emitAudio('explosion', { x: train.x, z: train.z, radius: 3.5, big: true });
      this.sim?.pushEffect?.({
        type: 'explosion',
        blastProfile: isEmp ? 'emp_plasma' : 'kinetic',
        x: train.x,
        y: train.y + 0.5,
        z: train.z,
        radius: 3.8,
        big: true,
        shake: 0.35,
        life: 0.65,
        maxLife: 0.65,
      });

      if (train.cargoRemaining > 0) {
        train.cargoRemaining--;
        if (typeof this.sim?.caches?.spawnAlloyCache === 'function') {
          this.sim.caches.spawnAlloyCache(train.x + 1.5, train.z + 1.5, 240);
        } else {
          this.maglev.cargoDrops.push({
            id: this.maglev.cargoDrops.length + 1,
            x: train.x + 1.5,
            y: getGroundY(this.sim, train.x + 1.5, train.z + 1.5),
            z: train.z + 1.5,
            alloy: 240,
            collected: false,
          });
        }
      }
      return true;
    }
    return false;
  }

  // ---- 3. DESTRUCTIBLE & HOLO-REPAIRABLE BRIDGES ----

  // A link belongs to a crossing only when one of its crossings names that span's id (#59).
  private _findLinksForCrossing(id: number | string): Link[] {
    const links = this.sim?.map?.worldGraph?.links;
    if (!Array.isArray(links) || links.length === 0) return [];
    const idStr = String(id);
    const matched: Link[] = [];
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (!l || !Array.isArray(l.crossings)) continue;
      if (l.crossings.some((cr) => cr && cr.bridgeId !== undefined && String(cr.bridgeId) === idStr)) {
        matched.push(l);
      }
    }
    return matched;
  }

  private _syncWorldGraphCrossingStates(): void {
    const links = this.sim?.map?.worldGraph?.links;
    if (!Array.isArray(links) || links.length === 0) return;

    const severed = new Set<number>(this._initiallySeveredLinkIds);
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      if (b.state !== 'destroyed') continue;
      const matches = this._findLinksForCrossing(b.id);
      for (let k = 0; k < matches.length; k++) severed.add(matches[k].id);
    }
    for (let i = 0; i < this.collapsibleChokes.length; i++) {
      const c = this.collapsibleChokes[i];
      if (c.state !== 'collapsed') continue;
      const matches = this._findLinksForCrossing(c.id);
      for (let k = 0; k < matches.length; k++) severed.add(matches[k].id);
    }

    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (!l || (l.cls !== 'highway' && l.cls !== 'arterial' && l.cls !== 'track' && l.cls !== 'maglev')) continue;
      l.state = severed.has(l.id) ? 'severed' : 'intact';
    }
  }

  _setBridgeWalkability(bridge: BridgeEntry, walkable: boolean): void {
    const map = this.sim?.map;
    if (!map?.walkGrid) return;
    for (let i = 0; i < bridge.tiles.length; i++) {
      const t = bridge.tiles[i];
      if (t.idx >= 0 && t.idx < map.walkGrid.length) {
        map.walkGrid[t.idx] = walkable ? 1 : 0;
        if (!walkable && map.buildGrid) {
          map.buildGrid[t.idx] = 0;
        }
      }
    }
    this.sim?.pathfinder?.invalidateReachabilityCache?.();
  }

  destroyBridge(bridgeId: number | string): boolean {
    const b = this.bridges.find((item) => item.id === bridgeId);
    if (!b || b.state === 'destroyed') return false;

    b.state = 'destroyed';
    b.hp = 0;
    this._netVer++;
    this._setBridgeWalkability(b, false);
    this._syncWorldGraphCrossingStates();

    // Sink any non-flying units currently crossing the bridge span
    const tileSet = new Set(b.tiles.map((t) => t.idx));
    const units = this.sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.flying || u.maglev || u.movementClass === 'hover') continue;
      const ut = this.sim?.map?.worldToTile?.(u.x, u.z) || {
        tx: Math.floor(u.x / TILE_SIZE),
        tz: Math.floor(u.z / TILE_SIZE),
      };
      const idx = ut.tz * MAP_SIZE + ut.tx;
      if (tileSet.has(idx)) {
        this.sim?.damageUnit?.(u, u.hp + 9999, null, { isAcidSink: true });
      }
    }

    this.sim?.pushEffect?.({
      type: 'explosion',
      blastProfile: 'kinetic',
      x: b.x,
      y: b.y + 0.6,
      z: b.z,
      radius: Math.max(4.0, b.length),
      big: true,
      shake: 0.6,
      life: 0.85,
      maxLife: 0.85,
    });
    const label =
      b.kind === 'viaduct' ? 'VIADUCT DESTROYED!' : b.kind === 'causeway' ? 'CAUSEWAY DESTROYED!' : 'BRIDGE DESTROYED!';
    this._emitPopup(label, b.x, b.z, this.sim?.localTeam ?? 0, '#ff4545');
    this._emitAudio('bridge_collapse', { x: b.x, z: b.z, bridgeId: b.id });
    this._emitAudio('bridge_destroyed', { x: b.x, z: b.z, bridgeId: b.id });
    return true;
  }

  damageBridge(bridgeId: number | string, dmg: number, meta: { instant?: boolean } = {}): boolean {
    const b = this.bridges.find((item) => item.id === bridgeId);
    if (!b || b.state === 'destroyed') return false;
    if (meta.instant) return this.destroyBridge(bridgeId);
    if (!Number.isFinite(dmg) || dmg <= 0) return false;
    b.hp = Math.max(0, b.hp - dmg);
    this._netVer++;
    if (b.hp <= 0) {
      return this.destroyBridge(bridgeId);
    }
    return true;
  }

  hackBridge(sapper: UnitState | null | undefined, bridgeId: number | string | null = null): BridgeEntry | null {
    if (!sapper || sapper.hp <= 0) return null;
    if (!(sapper.isEngineer || sapper.type === 'engineer')) return null;

    let target: BridgeEntry | null = null;
    let bestDist = 4.5;
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      if (bridgeId !== null && b.id !== bridgeId) continue;
      if (b.state !== 'destroyed') continue;
      const dKiosk = Math.hypot(sapper.x - b.kioskX, sapper.z - b.kioskZ);
      const dSpan = Math.hypot(sapper.x - b.x, sapper.z - b.z);
      const d = Math.min(dKiosk, dSpan);
      if (d <= bestDist) {
        bestDist = d;
        target = b;
      }
    }
    if (!target) return null;

    target.state = 'holo';
    target.hp = Math.round(target.maxHp * 0.75);
    target.holoTeam = sapper.team;
    target.holoTimer = 45.0;
    target.holoActive = true;
    this._netVer++;
    this._setBridgeWalkability(target, true);
    this._syncWorldGraphCrossingStates();

    this.sim?.pushEffect?.({
      type: 'repair_spark',
      x: target.x,
      y: target.y + 0.8,
      z: target.z,
      bx: sapper.x,
      bz: sapper.z,
      life: 0.65,
      maxLife: 0.65,
    });
    const holoLabel =
      target.kind === 'viaduct'
        ? 'HOLO-VIADUCT ONLINE!'
        : target.kind === 'causeway'
          ? 'HOLO-CAUSEWAY ONLINE!'
          : 'HOLO-BRIDGE ONLINE!';
    this._emitPopup(holoLabel, target.x, target.z, sapper.team, '#3ef7ff');
    this._emitAudio('bridge_holo', { x: target.x, z: target.z, team: sapper.team, bridgeId: target.id });
    return target;
  }

  // ---- 4. GARRISONABLE URBAN STRONGPOINTS ----

  enterGarrison(unit: UnitState | null | undefined, strongpointId: number | string | null = null): boolean {
    if (!unit || unit.hp <= 0 || unit.hasRelicId || unit.garrisonedIn) return false;
    if (unit.type !== 'droid' && unit.type !== 'rocket') return false;

    const sceneRulesOn = this.sim?.mutators?.sceneRules !== false;
    let sp: GarrisonEntry | null = null;
    let bestDist = 4.2;
    for (let i = 0; i < this.garrisons.length; i++) {
      const g = this.garrisons[i];
      if (!sceneRulesOn && isNewSceneRuleItem('garrison', g)) continue;
      const maxOcc = g.maxOccupants ?? MAX_GARRISON_OCCUPANTS;
      if (g.destroyed || g.occupants.length >= maxOcc) continue;
      if (strongpointId !== null && g.id !== strongpointId) continue;
      if (g.owner >= 0 && !this.sim?.isAllyTeam?.(g.owner, unit.team) && g.owner !== unit.team) continue;
      const d = Math.hypot(unit.x - g.x, unit.z - g.z);
      if (d <= bestDist) {
        bestDist = d;
        sp = g;
      }
    }
    if (!sp) return false;

    if (sp.owner < 0) sp.owner = unit.team;
    unit.garrisonedIn = sp.id;
    sp.occupants.push({
      id: unit.id,
      type: unit.type,
      team: unit.team,
      hp: unit.hp,
      maxHp: unit.maxHp,
      kills: unit.kills || 0,
      vetRank: unit.vetRank || 0,
      yaw: unit.yaw || 0,
    });
    this._netVer++;

    // Remove unit from active field array while sheltered inside bunker
    const units = this.sim?.units;
    if (Array.isArray(units)) {
      const idx = units.findIndex((item) => item && item.id === unit.id);
      if (idx >= 0) units.splice(idx, 1);
      this.sim?.unitById?.delete?.(unit.id);
    }

    const spMaxOcc = sp.maxOccupants ?? MAX_GARRISON_OCCUPANTS;
    this._emitPopup(`GARRISONED (${sp.occupants.length}/${spMaxOcc})`, sp.x, sp.z, unit.team, '#a8ff4a');
    return true;
  }

  ejectGarrison(team: number, strongpointId: number | string): Array<UnitState | Record<string, unknown>> {
    const sp = this.garrisons.find((g) => g.id === strongpointId);
    if (!sp || sp.occupants.length === 0) return [];
    if (sp.owner >= 0 && sp.owner !== team && !this.sim?.isAllyTeam?.(sp.owner, team)) return [];

    const ejected: Array<UnitState | Record<string, unknown>> = [];
    for (let i = 0; i < sp.occupants.length; i++) {
      const occ = sp.occupants[i];
      const ang = (i / Math.max(1, sp.occupants.length)) * Math.PI * 2;
      const pos = findSafeWalkableSpot(this.sim, sp.x + Math.cos(ang) * 2.4, sp.z + Math.sin(ang) * 2.4, 5);
      let restored: UnitState | Record<string, unknown> | null = null;
      if (typeof this.sim?.spawnUnit === 'function') {
        const spawned = this.sim.spawnUnit(occ.team, occ.type, pos.x, pos.z, occ.yaw || 0);
        if (spawned) {
          const tempId = spawned.id;
          spawned.id = occ.id;
          if (this.sim.unitById) {
            this.sim.unitById.delete(tempId);
            this.sim.unitById.set(occ.id, spawned);
          }
          spawned.kills = occ.kills || 0;
          spawned.vetRank = occ.vetRank || 0;
          this.sim._recalcUnitStats?.(spawned);
          spawned.hp = Math.min(spawned.maxHp, Math.max(1, occ.hp));
          spawned.garrisonedIn = null;
          if (this.sim.stats?.[occ.team]) {
            this.sim.stats[occ.team].unitsBuilt = Math.max(0, (this.sim.stats[occ.team].unitsBuilt || 0) - 1);
          }
          restored = spawned;
        }
      } else {
        const fallback = { ...occ, x: pos.x, z: pos.z, garrisonedIn: null };
        this.sim?.units?.push(fallback as unknown as UnitState);
        this.sim?.unitById?.set?.(occ.id, fallback as unknown as UnitState);
        restored = fallback;
      }
      if (restored) ejected.push(restored);
    }

    sp.occupants.length = 0;
    sp.owner = -1;
    this._netVer++;
    this._emitPopup('GARRISON EJECTED', sp.x, sp.z, team, '#f5c438');
    return ejected;
  }

  /**
   * Fire range of a garrison, in world units: 12 (14 with a rocket droid inside) for the
   * `GARRISON_TYPES` rangeBonus of 2.5 the strongpoint and the bunker have, as on master, and less for
   * a smaller bonus (the fortified ruin's 1.5).
   */
  garrisonFireRange(g: GarrisonEntry, hasRocket: boolean): number {
    const spec = g.type ? GARRISON_TYPES[g.type as keyof typeof GARRISON_TYPES] : undefined;
    return (hasRocket ? 14.0 : 12.0) + (spec ? spec.rangeBonus - 2.5 : 0);
  }

  /** Seconds between garrison volleys: 0.75 at the strongpoint's fireRateMult of 1.15, longer below it. */
  garrisonFireCooldown(g: GarrisonEntry): number {
    const spec = g.type ? GARRISON_TYPES[g.type as keyof typeof GARRISON_TYPES] : undefined;
    return 0.75 / Math.max(0.5, (spec?.fireRateMult ?? 1.15) / 1.15);
  }

  damageGarrison(
    strongpointId: number | string,
    dmg: number,
    attacker:
      | UnitState
      | { type?: string; weapon?: { bonusVsBuilding?: number; projectile?: string } | null }
      | null = null,
    meta: { projectile?: string; type?: string } = {}
  ): boolean {
    const sp = this.garrisons.find((g) => g.id === strongpointId);
    if (!sp || sp.destroyed || !Number.isFinite(dmg) || dmg <= 0) return false;
    if (this.sim?.mutators?.sceneRules === false && isNewSceneRuleItem('garrison', sp)) return false;

    let mult = 1.0 - clamp(sp.armor ?? 0, 0, 0.75);
    if (attacker?.weapon?.bonusVsBuilding) mult *= attacker.weapon.bonusVsBuilding;
    const proj = meta?.projectile || meta?.type || attacker?.weapon?.projectile || '';
    const isClearer = attacker?.type === 'flamer' || attacker?.type === 'purge' || proj === 'flame' || proj === 'chem';
    if (isClearer) mult *= 1.65;

    sp.hp = Math.max(0, sp.hp - dmg * mult);
    this._netVer++;
    if (sp.hp <= 0) {
      sp.destroyed = true;
      if (isClearer) {
        // Flamer/Purge clears garrisoned droids completely
        sp.occupants.length = 0;
        sp.owner = -1;
      } else if (sp.occupants.length > 0) {
        for (let i = 0; i < sp.occupants.length; i++) {
          sp.occupants[i].hp = Math.max(1, Math.round(sp.occupants[i].hp * 0.4));
        }
        this.ejectGarrison(sp.owner, sp.id);
      }
      this.sim?.pushEffect?.({
        type: 'explosion',
        blastProfile: isClearer ? 'thermal' : 'kinetic',
        x: sp.x,
        y: sp.y + 0.8,
        z: sp.z,
        radius: 3.4,
        big: true,
        shake: 0.4,
        life: 0.65,
        maxLife: 0.65,
      });
      this._emitAudio('explosion', { x: sp.x, z: sp.z, radius: 3.4, big: true });
    }
    return true;
  }

  // ---- 5. HIGH-GROUND HELPER ----

  getHighGroundBonus(
    attacker: { x: number; y?: number; z: number } | null | undefined,
    target: { x: number; y?: number; z: number } | null | undefined
  ): { hasHighGround: boolean; rangeMult: number; damageMult: number; sightBonus: number; elevDiff: number } {
    if (!attacker || !target) {
      return FLAT_HIGH_GROUND_BONUS;
    }
    const aElev =
      typeof this.sim?.map?.getHeightAtWorld === 'function'
        ? this.sim.map.getHeightAtWorld(attacker.x, attacker.z)
        : (attacker.y ?? 0);
    const tElev =
      typeof this.sim?.map?.getHeightAtWorld === 'function'
        ? this.sim.map.getHeightAtWorld(target.x, target.z)
        : (target.y ?? 0);
    const elevDiff = (Number.isFinite(aElev) ? aElev : 0) - (Number.isFinite(tElev) ? tElev : 0);

    if (elevDiff >= HIGH_GROUND_MIN_ELEV) {
      return {
        hasHighGround: true,
        rangeMult: 1.15,
        damageMult: 1.12,
        sightBonus: 3,
        elevDiff,
      };
    }
    return FLAT_HIGH_GROUND_BONUS;
  }

  // ---- 7. COLLAPSIBLE URBAN CHOKEPOINTS ----

  _setChokeWalkability(choke: CollapsibleChoke, blocked: boolean): void {
    const map = this.sim?.map;
    if (!map?.walkGrid) return;
    for (let i = 0; i < choke.tiles.length; i++) {
      const t = choke.tiles[i];
      if (t.idx >= 0 && t.idx < map.walkGrid.length) {
        map.walkGrid[t.idx] = blocked ? 0 : (t.prevWalk ?? 1);
      }
    }
    this.sim?.pathfinder?.invalidateReachabilityCache?.();
  }

  private _isWaveDirectorAttacker(attacker: { team?: number } | null | undefined): boolean {
    const t = attacker?.team;
    return (
      this.sim?.gameMode === 'siege_protocol' &&
      typeof t === 'number' &&
      t >= 0 &&
      Boolean(this.sim?.teams?.[t]?.isWaveDirector)
    );
  }

  collapseChoke(chokeId: number | string, attacker: { team?: number } | null = null): boolean {
    if (this._isWaveDirectorAttacker(attacker)) return false;
    const c = this.collapsibleChokes.find((item) => item.id === chokeId);
    if (!c || c.state !== 'intact') return false;
    if (this.sim?.mutators?.sceneRules === false && isNewSceneRuleItem('choke', c)) return false;

    c.state = 'collapsed';
    c.hp = 0;
    c.debrisHp = c.debrisMaxHp || 350;
    c.clearTimer = 45.0;
    this._netVer++;
    this._setChokeWalkability(c, true);
    this._syncWorldGraphCrossingStates();

    // Crush/damage ground units caught directly under arch
    const units = this.sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.flying || u.maglev || u.movementClass === 'hover') continue;
      const d = Math.hypot(u.x - c.x, u.z - c.z);
      if (d <= 3.2) {
        this.sim?.damageUnit?.(u, 65 * (1 - 0.4 * (d / 3.2)), attacker, { isChokeCollapse: true });
      }
    }

    this.sim?.pushEffect?.({
      type: 'explosion',
      blastProfile: 'kinetic',
      x: c.x,
      y: c.y + 0.8,
      z: c.z,
      radius: 3.6,
      big: true,
      shake: 0.45,
      life: 0.7,
      maxLife: 0.7,
    });
    this._emitPopup(
      c.kind === 'tunnel' ? 'TUNNEL PORTAL COLLAPSED!' : 'CHOKEPOINT COLLAPSED!',
      c.x,
      c.z,
      attacker?.team ?? this.sim?.localTeam ?? 0,
      '#ff9c38'
    );
    this._emitAudio('building_collapse', { x: c.x, z: c.z, chokeId: c.id });
    return true;
  }

  clearChoke(chokeId: number | string, attacker: { team?: number } | null = null): boolean {
    if (this._isWaveDirectorAttacker(attacker)) return false;
    const c = this.collapsibleChokes.find((item) => item.id === chokeId);
    if (!c || c.state !== 'collapsed') return false;

    c.state = 'cleared';
    c.debrisHp = 0;
    this._netVer++;
    this._setChokeWalkability(c, false);
    this._syncWorldGraphCrossingStates();

    if (attacker && (attacker.team ?? -1) >= 0 && typeof this.sim?.depositAlloy === 'function') {
      this.sim.depositAlloy(attacker.team!, 45, { silent: true });
    }
    this._emitPopup(
      c.kind === 'tunnel' ? 'TUNNEL CLEARED!' : 'CHOKE CLEARED!',
      c.x,
      c.z,
      attacker?.team ?? this.sim?.localTeam ?? 0,
      '#a8ff4a'
    );
    return true;
  }

  damageChoke(chokeId: number | string, dmg: number, attacker: { team?: number } | null = null): boolean {
    if (this._isWaveDirectorAttacker(attacker)) return false;
    const c = this.collapsibleChokes.find((item) => item.id === chokeId);
    if (!c || c.state === 'cleared' || !Number.isFinite(dmg) || dmg <= 0) return false;
    if (this.sim?.mutators?.sceneRules === false && isNewSceneRuleItem('choke', c)) return false;
    if (c.state === 'intact') {
      c.hp = Math.max(0, c.hp - dmg);
      this._netVer++;
      if (c.hp <= 0) return this.collapseChoke(chokeId, attacker);
      return true;
    }
    if (c.state === 'collapsed') {
      c.debrisHp = Math.max(0, c.debrisHp - dmg);
      this._netVer++;
      if (c.debrisHp <= 0) return this.clearChoke(chokeId, attacker);
      return true;
    }
    return false;
  }

  // ---- PER-TICK UPDATES ----

  _updateLandmarks(dt: number): void {
    const sim = this.sim;
    const units = sim?.units || [];
    const buildings = sim?.buildings || [];

    // Tick Skydrop Pad cooldowns
    const keys = Object.keys(this.skydropCooldowns);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (this.skydropCooldowns[k] > 0) {
        this.skydropCooldowns[k] = Math.max(0, this.skydropCooldowns[k] - dt);
        this._netVer++;
      }
    }

    const sceneRulesOn = sim?.mutators?.sceneRules !== false;
    const activeRepairTeams = new Set<number>();
    for (let i = 0; i < this.techLandmarks.length; i++) {
      const lm = this.techLandmarks[i];
      lm.animPhase = (lm.animPhase + dt * 1.4) % (Math.PI * 2);
      if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) continue;

      // Sapper instant proximity capture, or an armed ground unit capture hold (TECH_LANDMARKS captureTime)
      let capturedBySapper = false;
      if (sim?._unitGridBuiltTick === sim?.tick && sim?._unitGridCells) {
        const invCell = 1.0 / (sim._unitGridCellSize || 10);
        const dim = sim._unitGridDim || 29;
        const maxC = dim - 1;
        const minCx = clamp(Math.floor((lm.x - 4.2) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((lm.x + 4.2) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((lm.z - 4.2) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((lm.z + 4.2) * invCell), 0, maxC);
        let bestSapper: UnitState | null = null;
        let bestIdx = Infinity;
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0 || !(u.isEngineer || u.type === 'engineer')) continue;
              if (u.team === lm.owner) continue;
              const dx = u.x - lm.x;
              const dz = u.z - lm.z;
              if (dx * dx + dz * dz <= 4.2 * 4.2) {
                const idx = u._simIdx ?? ui;
                if (idx < bestIdx) {
                  bestIdx = idx;
                  bestSapper = u;
                }
              }
            }
          }
        }
        if (bestSapper) {
          this.captureLandmark(bestSapper, lm.id);
          capturedBySapper = true;
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || !(u.isEngineer || u.type === 'engineer')) continue;
          if (u.team === lm.owner) continue;
          if (Math.hypot(u.x - lm.x, u.z - lm.z) <= 4.2) {
            this.captureLandmark(u, lm.id);
            capturedBySapper = true;
            break;
          }
        }
      }
      if (!capturedBySapper) {
        const lmCfg = TECH_LANDMARKS[lm.type as keyof typeof TECH_LANDMARKS];
        const captureHoldSec = lmCfg?.captureTime ?? 6.0;
        const res = this._updateCapturePoint(lm, 4.8, captureHoldSec, dt);
        if (res.captured && res.newOwner !== undefined) {
          this._onLandmarkCaptured(lm, res.newOwner, res.prevOwner ?? -1);
        }
      }

      if (lm.owner >= 0 && lm.type === 'nano_gantry') {
        activeRepairTeams.add(lm.owner);
      }
    }

    // Nano-Gantry global out-of-combat mechanical repair (+2.5 HP/s)
    if (activeRepairTeams.size > 0) {
      const healAmt = 2.5 * dt;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || u.hp <= 0 || u.hp >= u.maxHp) continue;
        if (!activeRepairTeams.has(u.team)) continue;
        if (((u.selfRepairCooldown as number) || 0) <= 0) {
          u.hp = Math.min(u.maxHp, u.hp + healAmt);
        }
      }
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || b.hp >= b.maxHp) continue;
        if (!activeRepairTeams.has(b.team)) continue;
        if (((b.selfRepairCooldown as number) || 0) <= 0) {
          b.hp = Math.min(b.maxHp, b.hp + healAmt);
        }
      }
    }
  }

  _updateCapturePoint(
    point: { x: number; z: number; owner: number; captureTeam: number; captureProgress: number },
    radius: number,
    captureSec: number,
    dt: number
  ): { captured: boolean; prevOwner?: number; newOwner?: number } {
    const sim = this.sim;
    const units = sim?.units || [];
    let soleTeam = -1;
    let soleIdx = Infinity;
    let contested = false;
    const r2 = radius * radius;
    if (sim?._unitGridBuiltTick === sim?.tick && sim?._unitGridCells) {
      const invCell = 1.0 / (sim._unitGridCellSize || 10);
      const dim = sim._unitGridDim || 29;
      const maxC = dim - 1;
      const minCx = clamp(Math.floor((point.x - radius) * invCell), 0, maxC);
      const maxCx = clamp(Math.floor((point.x + radius) * invCell), 0, maxC);
      const minCz = clamp(Math.floor((point.z - radius) * invCell), 0, maxC);
      const maxCz = clamp(Math.floor((point.z + radius) * invCell), 0, maxC);
      for (let cz = minCz; cz <= maxCz && !contested; cz++) {
        const rowOff = cz * dim;
        for (let cx = minCx; cx <= maxCx && !contested; cx++) {
          const cell = sim._unitGridCells[rowOff + cx];
          for (let i = 0; i < cell.length; i++) {
            const u = cell[i];
            if (!holdsCapturePoint(u)) continue;
            const dx = u.x - point.x;
            const dz = u.z - point.z;
            if (dx * dx + dz * dz <= r2) {
              const idx = u._simIdx ?? i;
              if (soleTeam === -1) {
                soleTeam = u.team;
                soleIdx = idx;
              } else if (soleTeam !== u.team && !sim?.isAllyTeam?.(soleTeam, u.team)) {
                contested = true;
                break;
              } else if (idx < soleIdx) {
                soleTeam = u.team;
                soleIdx = idx;
              }
            }
          }
        }
      }
    } else {
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!holdsCapturePoint(u)) continue;
        if (Math.hypot(u.x - point.x, u.z - point.z) <= radius) {
          if (soleTeam === -1) {
            soleTeam = u.team;
          } else if (soleTeam !== u.team && !sim?.isAllyTeam?.(soleTeam, u.team)) {
            contested = true;
            break;
          }
        }
      }
    }

    if (!contested && soleTeam >= 0 && point.owner !== soleTeam) {
      if (point.captureTeam !== soleTeam) {
        point.captureTeam = soleTeam;
        point.captureProgress = 0;
      }
      point.captureProgress = Math.min(1, point.captureProgress + dt / captureSec);
      this._netVer++;
      if (point.captureProgress >= 1) {
        const prev = point.owner;
        point.owner = soleTeam;
        point.captureTeam = -1;
        point.captureProgress = 0;
        return { captured: true, prevOwner: prev, newOwner: soleTeam };
      }
    } else if (soleTeam === -1 && point.captureProgress > 0) {
      point.captureProgress = Math.max(0, point.captureProgress - dt * 0.25);
      if (point.captureProgress <= 0) point.captureTeam = -1;
      this._netVer++;
    }
    return { captured: false };
  }

  _updateMaglev(dt: number): void {
    if (!this.maglev.active || this.maglev.waypoints.length < 2) return;
    const sim = this.sim;
    const train = this.maglev.train;

    if (train.hitFlash > 0) train.hitFlash = Math.max(0, train.hitFlash - dt * 4.0);

    // Update waystations capture & pass cooldown
    for (let i = 0; i < this.maglev.waystations.length; i++) {
      const ws = this.maglev.waystations[i];
      if (ws.passCooldown > 0) ws.passCooldown = Math.max(0, ws.passCooldown - dt);
      const res = this._updateCapturePoint(ws, 4.8, 3.0, dt);
      if (res.captured) {
        this._emitPopup('WAYSTATION CAPTURED!', ws.x, ws.z, ws.owner, '#f5c438');
        this._emitAudio('capture', { x: ws.x, z: ws.z, team: ws.owner });
      }
    }

    // Fallback cargo drop pickup if sim.caches wasn't present
    for (let i = this.maglev.cargoDrops.length - 1; i >= 0; i--) {
      const drop = this.maglev.cargoDrops[i];
      const units = sim?.units || [];
      for (let ui = 0; ui < units.length; ui++) {
        const u = units[ui];
        if (!u || u.hp <= 0 || u.team < 0) continue;
        if (Math.hypot(u.x - drop.x, u.z - drop.z) <= 2.6) {
          sim?.depositAlloy?.(u.team, drop.alloy, { silent: true });
          this._emitPopup(`+${drop.alloy} CARGO ALLOY!`, drop.x, drop.z, u.team, '#f5c438');
          this.maglev.cargoDrops.splice(i, 1);
          break;
        }
      }
    }

    if (train.state === 'derailed') {
      train.derailTimer -= dt;
      if (train.derailTimer <= 0) {
        train.state = 'running';
        train.hp = train.maxHp;
        train.cargoRemaining = 3;
        train.speed = 6.0;
        this._netVer++;
      }
      return;
    }

    if (!this.maglev.spline || this.maglev.spline.totalLen <= 0) {
      this._syncMaglevSplineAndStations();
    }
    const spline = this.maglev.spline;
    if (!spline || spline.totalLen <= 0) return;

    train.prevX = train.x;
    train.prevZ = train.z;
    const totalLen = spline.totalLen;
    let arcDist = (((Number.isFinite(train.arcDist) ? (train.arcDist as number) : 0) % totalLen) + totalLen) % totalLen;

    if (train.state === 'docked') {
      train.speed = 0;
      train.dockTimer = Math.max(0, (train.dockTimer ?? 0) - dt);
      if (train.dockTimer <= 0) {
        train.state = 'running';
        train.dockedStationId = -1;
        train.speed = 3.5;
        this._netVer++;
      }
      return;
    }
    this._netVer++;

    // Smooth deceleration when approaching a ready waystation
    const cruiseSpeed = 14.5;
    let nearestAhead = Infinity;
    for (let i = 0; i < this.maglev.waystations.length; i++) {
      const ws = this.maglev.waystations[i];
      if (ws.passCooldown > 0 || ws.arcDist === undefined) continue;
      const forwardDist = (((ws.arcDist - arcDist) % totalLen) + totalLen) % totalLen;
      if (forwardDist < nearestAhead) nearestAhead = forwardDist;
    }
    const targetSpeed =
      nearestAhead < 14.0 ? clamp((nearestAhead / 14.0) * cruiseSpeed, 3.0, cruiseSpeed) : cruiseSpeed;
    const accelRate = targetSpeed < train.speed ? 12.0 : 9.0;
    const speedBlend = clamp(dt * accelRate, 0, 1);
    train.speed = train.speed + (targetSpeed - train.speed) * speedBlend;

    arcDist = (arcDist + train.speed * dt) % totalLen;
    train.arcDist = arcDist;

    const lead = sampleClosedPath(spline, arcDist, _leadSampleScratch);
    train.x = lead.x;
    train.z = lead.z;
    train.y = computeMaglevBridgeClearanceY(sim, lead.x, lead.z, getGroundY(sim, lead.x, lead.z) + 1.08);
    train.yaw = lerpAngle(train.yaw, lead.yaw, clamp(dt * 12, 0, 1));
    if (!Array.isArray(train.cars) || train.cars.length !== 2) {
      train.cars = [sampleClosedPath(spline, arcDist - 4.8), sampleClosedPath(spline, arcDist - 9.6)];
    } else {
      sampleClosedPath(spline, arcDist - 4.8, train.cars[0]);
      sampleClosedPath(spline, arcDist - 9.6, train.cars[1]);
    }

    // Stop & dock at Waystations, delivering freight payouts to controlling team
    for (let i = 0; i < this.maglev.waystations.length; i++) {
      const ws = this.maglev.waystations[i];
      if (ws.passCooldown > 0) continue;
      const dPos = Math.hypot(train.x - ws.x, train.z - ws.z);
      if (dPos <= 3.6) {
        ws.passCooldown = 14.0;
        train.state = 'docked';
        train.speed = 0;
        train.dockedStationId = ws.id;
        train.dockTimer = ws.owner >= 0 ? 2.8 : 1.6;
        const ts = ws.owner >= 0 ? sim?.teams?.[ws.owner] : null;
        if (ts && !ts.defeated) {
          if (typeof sim.depositCredits === 'function') {
            sim.depositCredits(ws.owner, 180, ws.x, ws.z);
          } else {
            ts.credits = (ts.credits || 0) + 180;
          }
          if (typeof sim.depositAlloy === 'function') {
            sim.depositAlloy(ws.owner, 65, { silent: true });
          } else {
            ts.alloy = (ts.alloy || 0) + 65;
          }
          this._emitPopup('+180 VTX / +65 ALLOY', ws.x, ws.z, ws.owner, '#ffd94a');
          this._emitAudio('maglev_horn', { x: train.x, z: train.z, team: ws.owner });
        } else {
          this._emitAudio('maglev_horn', { x: train.x, z: train.z, team: -1 });
        }
        break;
      }
    }
  }

  _updateBridges(dt: number): void {
    const sim = this.sim;
    const units = sim?.units || [];
    const useGrid = sim?._unitGridBuiltTick === sim?.tick && Boolean(sim?._unitGridCells);
    const invCell = useGrid ? 1.0 / (sim?._unitGridCellSize || 10) : 0;
    const dim = useGrid ? sim?._unitGridDim || 29 : 0;
    const maxC = dim - 1;
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      if (b.state === 'holo') {
        const rem = Math.max(0, (b.holoTimer ?? 45.0) - dt);
        b.holoTimer = rem;
        b.holoActive = rem > 0;
        this._netVer++;
        if (rem <= 0) {
          this.destroyBridge(b.id);
        }
        continue;
      }
      if (b.state !== 'destroyed') continue;
      // Auto-hack if friendly Sapper stands at Kiosk
      if (useGrid && sim?._unitGridCells) {
        const minCx = clamp(Math.floor((b.kioskX - 2.8) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((b.kioskX + 2.8) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((b.kioskZ - 2.8) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((b.kioskZ + 2.8) * invCell), 0, maxC);
        let bestSapper: UnitState | null = null;
        let bestIdx = Infinity;
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0 || !(u.isEngineer || u.type === 'engineer')) continue;
              const dx = u.x - b.kioskX;
              const dz = u.z - b.kioskZ;
              if (dx * dx + dz * dz <= 2.8 * 2.8) {
                const idx = u._simIdx ?? ui;
                if (idx < bestIdx) {
                  bestIdx = idx;
                  bestSapper = u;
                }
              }
            }
          }
        }
        if (bestSapper) {
          this.hackBridge(bestSapper, b.id);
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0 || !(u.isEngineer || u.type === 'engineer')) continue;
          if (Math.hypot(u.x - b.kioskX, u.z - b.kioskZ) <= 2.8) {
            this.hackBridge(u, b.id);
            break;
          }
        }
      }
    }
  }

  _updateGarrisons(dt: number): void {
    const sim = this.sim;
    const units = sim?.units || [];
    const useGrid = sim?._unitGridBuiltTick === sim?.tick && Boolean(sim?._unitGridCells);
    const invCell = useGrid ? 1.0 / (sim?._unitGridCellSize || 10) : 0;
    const dim = useGrid ? sim?._unitGridDim || 29 : 0;
    const maxC = dim - 1;
    const sceneRulesOn = sim?.mutators?.sceneRules !== false;
    for (let i = 0; i < this.garrisons.length; i++) {
      const g = this.garrisons[i];
      if (!sceneRulesOn && isNewSceneRuleItem('garrison', g)) continue;
      if (g.destroyed || g.occupants.length === 0 || g.owner < 0) continue;

      if (g.cooldown > 0) g.cooldown = Math.max(0, g.cooldown - dt);

      let rocketCount = 0;
      let droidCount = 0;
      for (let oi = 0; oi < g.occupants.length; oi++) {
        if (g.occupants[oi].type === 'rocket') rocketCount++;
        else droidCount++;
      }

      const range = this.garrisonFireRange(g, rocketCount > 0);
      const cooldownBase = this.garrisonFireCooldown(g);
      const canHitAir = rocketCount > 0;

      let target: UnitState | null = null;
      let bestDist = range;
      let bestIdx = Infinity;
      if (useGrid && sim?._unitGridCells) {
        const minCx = clamp(Math.floor((g.x - range) * invCell), 0, maxC);
        const maxCx = clamp(Math.floor((g.x + range) * invCell), 0, maxC);
        const minCz = clamp(Math.floor((g.z - range) * invCell), 0, maxC);
        const maxCz = clamp(Math.floor((g.z + range) * invCell), 0, maxC);
        for (let cz = minCz; cz <= maxCz; cz++) {
          const rowOff = cz * dim;
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = sim._unitGridCells[rowOff + cx];
            for (let ui = 0; ui < cell.length; ui++) {
              const u = cell[ui];
              if (!u || u.hp <= 0) continue;
              if (!sim?.isEnemyTeam?.(g.owner, u.team)) continue;
              if (u.flying && !canHitAir) continue;
              const d = Math.hypot(u.x - g.x, u.z - g.z);
              const idx = u._simIdx ?? ui;
              if (d < bestDist || (d === bestDist && idx < bestIdx)) {
                bestDist = d;
                bestIdx = idx;
                target = u;
              }
            }
          }
        }
      } else {
        for (let ui = 0; ui < units.length; ui++) {
          const u = units[ui];
          if (!u || u.hp <= 0) continue;
          if (!sim?.isEnemyTeam?.(g.owner, u.team)) continue;
          if (u.flying && !canHitAir) continue;
          const d = Math.hypot(u.x - g.x, u.z - g.z);
          if (d <= bestDist) {
            bestDist = d;
            target = u;
          }
        }
      }

      if (target) {
        const nextYaw = lerpAngle(g.turretYaw, Math.atan2(target.x - g.x, target.z - g.z), clamp(dt * 8.0, 0, 1));
        if (nextYaw !== g.turretYaw) {
          g.turretYaw = nextYaw;
          this._netVer++;
        }
        if (g.cooldown <= 0) {
          g.cooldown = cooldownBase;
          const totalDmg = droidCount * 14 + rocketCount * 24;
          sim?.pushEffect?.({
            type: 'muzzle',
            x: g.x,
            y: g.y + 1.4,
            z: g.z,
            yaw: g.turretYaw,
            life: 0.12,
            maxLife: 0.12,
          });
          sim?.beams?.push?.({
            x0: g.x,
            y0: g.y + 1.4,
            z0: g.z,
            x1: target.x,
            y1: (target.y || 0) + 0.6,
            z1: target.z,
            color: '#f5c438',
            life: 0.12,
            maxLife: 0.12,
          });
          sim?.damageUnit?.(target, totalDmg, { team: g.owner, kind: 'garrison' });
        }
      }
    }
  }

  _updateSacredSites(dt: number): void {
    const sim = this.sim;
    for (let i = 0; i < this.sacredSites.length; i++) {
      const s = this.sacredSites[i];
      const res = this._updateCapturePoint(s, 5.2, 4.0, dt);
      if (res.captured) {
        this._emitPopup('RESONATOR CLAIMED!', s.x, s.z, s.owner, '#c842ff');
        this._emitAudio('capture', { x: s.x, z: s.z, team: s.owner });
      }
    }

    if (
      !sim ||
      sim.gameOver ||
      sim.mutators?.sacredVictory === false ||
      sim.gameMode === 'siege_protocol' ||
      sim.gameMode === 'monolith_siege' ||
      this.sacredSites.length < 3
    ) {
      if (this.sacredVictory.active) {
        this.sacredVictory.active = false;
        this._netVer++;
      }
      return;
    }

    let soleAlliance: number | null = null;
    let firstTeam = -1;
    let allHeld = true;
    for (let i = 0; i < this.sacredSites.length; i++) {
      const s = this.sacredSites[i];
      if (s.owner < 0) {
        allHeld = false;
        break;
      }
      const alliance = sim._getAlliance?.(s.owner) ?? sim.teams?.[s.owner]?.allianceTeam ?? s.owner;
      if (soleAlliance === null) {
        soleAlliance = alliance;
        firstTeam = s.owner;
      } else if (soleAlliance !== alliance) {
        allHeld = false;
        break;
      }
    }

    if (!allHeld || soleAlliance === null) {
      if (this.sacredVictory.active) this._netVer++;
      this.sacredVictory.active = false;
      this.sacredVictory.alliance = -1;
      this.sacredVictory.team = -1;
      this.sacredVictory.timeLeft = this.sacredVictory.duration;
      return;
    }

    if (!this.sacredVictory.active || this.sacredVictory.alliance !== soleAlliance) {
      this.sacredVictory.active = true;
      this.sacredVictory.alliance = soleAlliance;
      this.sacredVictory.team = firstTeam;
      this.sacredVictory.timeLeft = Math.max(0, this.sacredVictory.duration - dt);
      sim.pushAlert?.('sacred', 'SACRED RESONATOR VICTORY COUNTDOWN!', WORLD_SIZE * 0.5, WORLD_SIZE * 0.5, firstTeam);
    } else {
      this.sacredVictory.timeLeft = Math.max(0, this.sacredVictory.timeLeft - dt);
    }
    this._netVer++;
    if (this.sacredVictory.timeLeft <= 0) {
      const lt = sim.localTeam ?? 0;
      sim.gameOver = true;
      sim.victoryReason = 'sacred_resonator';
      sim.winningTeam = firstTeam;
      sim.winningAlliance = soleAlliance;
      if (sim.isAllyTeam?.(lt, firstTeam)) {
        sim.winner = lt;
      } else if ((sim.teams?.length || 2) === 2) {
        sim.winner = firstTeam;
      } else {
        sim.winner = soleAlliance;
      }
    }
  }

  _updateCollapsibleChokes(dt: number): void {
    for (let i = 0; i < this.collapsibleChokes.length; i++) {
      const c = this.collapsibleChokes[i];
      if (c.state === 'collapsed') {
        c.clearTimer -= dt;
        if (c.clearTimer <= 0) {
          this.clearChoke(c.id);
        }
      }
    }
  }

  update(dt: number): void {
    if (!this.sim || dt <= 0) return;
    this._updateLandmarks(dt);
    this._updateMaglev(dt);
    this._updateBridges(dt);
    this._updateGarrisons(dt);
    this._updateSacredSites(dt);
    this._updateCollapsibleChokes(dt);
  }

  getHudSummary(team = this.sim?.localTeam ?? 0) {
    const sceneRulesOn = this.sim?.mutators?.sceneRules !== false;
    return {
      techLandmarks: this.techLandmarks
        .filter((l) => sceneRulesOn || !isNewSceneRuleItem('techLandmark', l))
        .map((l) => ({
          id: l.id,
          type: l.type,
          x: l.x,
          z: l.z,
          owner: l.owner,
        })),
      skydropReady: this.hasSkydropPad(team) && (this.skydropCooldowns[team] || 0) <= 0,
      skydropCooldown: Math.max(0, this.skydropCooldowns[team] || 0),
      geoPowerBonus: this.getTeamPowerBonus(team),
      maglev: {
        active: this.maglev.active,
        train: { ...this.maglev.train },
        waystations: this.maglev.waystations.map((w) => ({ id: w.id, owner: w.owner, x: w.x, z: w.z })),
      },
      bridges: this.bridges.map((b) => ({
        id: b.id,
        kind: b.kind,
        state: b.state,
        hp: b.hp,
        maxHp: b.maxHp,
        x: b.x,
        z: b.z,
      })),
      garrisons: this.garrisons
        .filter((g) => sceneRulesOn || !isNewSceneRuleItem('garrison', g))
        .map((g) => ({
          id: g.id,
          type: g.type,
          owner: g.owner,
          count: g.occupants.length || g.occupantCount || 0,
          max: g.maxOccupants ?? MAX_GARRISON_OCCUPANTS,
          destroyed: g.destroyed,
          x: g.x,
          z: g.z,
        })),
      sacredSites: this.sacredSites.map((s) => ({
        id: s.id,
        owner: s.owner,
        captureTeam: s.captureTeam,
        captureProgress: s.captureProgress,
        x: s.x,
        z: s.z,
      })),
      sacredVictory: { ...this.sacredVictory },
      collapsibleChokes: this.collapsibleChokes
        .filter((c) => sceneRulesOn || !isNewSceneRuleItem('choke', c))
        .map((c) => ({
          id: c.id,
          kind: c.kind,
          type: c.type,
          state: c.state,
          hp: c.hp,
          debrisHp: c.debrisHp,
          x: c.x,
          z: c.z,
        })),
    };
  }

  serialize() {
    return {
      skydropCooldowns: { ...this.skydropCooldowns },
      techLandmarks: this.techLandmarks.map((l) => ({ ...l })),
      maglev: {
        active: this.maglev.active,
        waypoints: this.maglev.waypoints.map((p) => ({ ...p })),
        waystations: this.maglev.waystations.map((w) => ({ ...w })),
        train: { ...this.maglev.train },
        cargoDrops: this.maglev.cargoDrops.map((d) => ({ ...d })),
      },
      bridges: this.bridges.map((b) => ({ ...b, tiles: b.tiles.map((t) => ({ ...t })) })),
      garrisons: this.garrisons.map((g) => ({ ...g, occupants: g.occupants.map((o) => ({ ...o })) })),
      sacredSites: this.sacredSites.map((s) => ({ ...s })),
      sacredVictory: { ...this.sacredVictory },
      collapsibleChokes: this.collapsibleChokes.map((c) => ({ ...c, tiles: c.tiles.map((t) => ({ ...t })) })),
    };
  }

  restore(
    data:
      | {
          skydropCooldowns?: Record<string | number, number>;
          techLandmarks?: TechLandmark[];
          maglev?: Partial<MaglevState>;
          bridges?: BridgeEntry[];
          garrisons?: GarrisonEntry[];
          sacredSites?: SacredSite[];
          sacredVictory?: Partial<SacredVictoryState>;
          collapsibleChokes?: CollapsibleChoke[];
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    clearFogMemory(this.sim);
    this.skydropCooldowns = { ...(data.skydropCooldowns || {}) };
    if (Array.isArray(data.techLandmarks)) {
      this.techLandmarks = data.techLandmarks.map((l) => ({ ...l }));
    }
    if (data.maglev) {
      this.maglev.active = Boolean(data.maglev.active);
      this.maglev.waypoints = (data.maglev.waypoints || []).map((p) => ({ ...p }));
      this.maglev.waystations = (data.maglev.waystations || []).map((w) => ({ ...w }));
      if (data.maglev.train) this.maglev.train = { ...this.maglev.train, ...data.maglev.train };
      this.maglev.cargoDrops = (data.maglev.cargoDrops || []).map((d) => ({ ...d }));
      this._syncMaglevSplineAndStations();
    }
    // Chokes first, then bridges (#59): a choke that shares tiles with a causeway writes its saved
    // walk value back when it is cleared, which must not reopen a destroyed span applied after it.
    if (Array.isArray(data.collapsibleChokes)) {
      for (let i = 0; i < this.collapsibleChokes.length; i++) {
        this._setChokeWalkability(this.collapsibleChokes[i], false);
      }
      this.collapsibleChokes = data.collapsibleChokes.map((c) => ({
        ...c,
        tiles: (c.tiles || []).map((t) => ({ ...t })),
      }));
      for (let i = 0; i < this.collapsibleChokes.length; i++) {
        const c = this.collapsibleChokes[i];
        this._setChokeWalkability(c, c.state === 'collapsed');
      }
    }
    if (Array.isArray(data.bridges)) {
      for (let i = 0; i < this.bridges.length; i++) {
        this._setBridgeWalkability(this.bridges[i], true);
      }
      this.bridges = data.bridges.map((b) => ({ ...b, tiles: (b.tiles || []).map((t) => ({ ...t })) }));
      for (let i = 0; i < this.bridges.length; i++) {
        this._setBridgeWalkability(this.bridges[i], this.bridges[i].state !== 'destroyed');
      }
    }
    if (Array.isArray(data.garrisons)) {
      this.garrisons = data.garrisons.map((g) => ({ ...g, occupants: (g.occupants || []).map((o) => ({ ...o })) }));
    }
    if (Array.isArray(data.sacredSites)) {
      this.sacredSites = data.sacredSites.map((s) => ({ ...s }));
    }
    if (data.sacredVictory) {
      this.sacredVictory = { ...this.sacredVictory, ...data.sacredVictory };
    }
    this._reblockClosedCrossings();
    this._syncWorldGraphCrossingStates();
    this._netVer++;
    return true;
  }

  markNetDirty(): void {
    this._netVer++;
  }

  /**
   * Block the tiles of every destroyed span and collapsed choke again. A span or choke opened after
   * another closed one that shares its tiles writes walkable ground over them; this runs last.
   */
  private _reblockClosedCrossings(): void {
    for (let i = 0; i < this.collapsibleChokes.length; i++) {
      const c = this.collapsibleChokes[i];
      if (c.state === 'collapsed') this._setChokeWalkability(c, true);
    }
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i];
      if (b.state === 'destroyed') this._setBridgeWalkability(b, false);
    }
  }

  packNet() {
    const r1 = (n: number) => Math.round((n || 0) * 10) / 10;
    const r2 = (n: number) => Math.round((n || 0) * 100) / 100;
    return {
      skydropCooldowns: { ...this.skydropCooldowns },
      techLandmarks: this.techLandmarks.map((l): [number | string, number, number, number] => [
        l.id,
        l.owner,
        l.captureTeam,
        r2(l.captureProgress),
      ]),
      maglevTrain: this.maglev.active
        ? ([
            r1(this.maglev.train.x),
            r1(this.maglev.train.y),
            r1(this.maglev.train.z),
            r2(this.maglev.train.yaw),
            this.maglev.train.state,
            Math.round(this.maglev.train.hp),
            this.maglev.train.cargoRemaining,
          ] as [number, number, number, number, string, number, number])
        : null,
      waystations: this.maglev.waystations.map((w): [number | string, number, number, number] => [
        w.id,
        w.owner,
        w.captureTeam,
        r2(w.captureProgress),
      ]),
      bridges: this.bridges.map((b): [number | string, string, number, number, CrossingKind] => [
        b.id,
        b.state,
        Math.round(b.hp),
        b.holoTeam,
        b.kind,
      ]),
      holoBridgeTimers: this.bridges
        .filter((b) => b.state === 'holo')
        .map((b): [number | string, number] => [b.id, r1(b.holoTimer ?? 0)]),
      garrisons: this.garrisons.map((g): [number | string, number, number, number, number, number] => [
        g.id,
        g.owner,
        Math.round(g.hp),
        g.occupants.length,
        g.destroyed ? 1 : 0,
        r2(g.turretYaw),
      ]),
      sacredSites: this.sacredSites.map((s): [number | string, number, number, number] => [
        s.id,
        s.owner,
        s.captureTeam,
        r2(s.captureProgress),
      ]),
      sacredVictory: this.sacredVictory.active
        ? ([1, this.sacredVictory.team, this.sacredVictory.alliance, r1(this.sacredVictory.timeLeft)] as [
            number,
            number,
            number,
            number,
          ])
        : ([0] as [number]),
      chokes: this.collapsibleChokes.map((c): [number | string, string, number, number, CrossingKind] => [
        c.id,
        c.state,
        Math.round(c.hp),
        Math.round(c.debrisHp),
        c.kind,
      ]),
    };
  }

  applyNet(
    data:
      | {
          skydropCooldowns?: Record<string | number, number>;
          techLandmarks?: Array<[number | string, number, number, number]>;
          maglevTrain?: [number, number, number, number, string, number, number] | null;
          waystations?: Array<[number | string, number, number, number]>;
          bridges?: Array<[number | string, string, number, number, CrossingKind?]>;
          holoBridgeTimers?: Array<[number | string, number]>;
          garrisons?: Array<[number | string, number, number, number, number, number]>;
          sacredSites?: Array<[number | string, number, number, number]>;
          sacredVictory?: number[];
          chokes?: Array<[number | string, string, number, number, CrossingKind?]>;
        }
      | null
      | undefined
  ): boolean {
    if (!data || typeof data !== 'object') return false;
    if (data.skydropCooldowns) this.skydropCooldowns = { ...data.skydropCooldowns };
    if (Array.isArray(data.techLandmarks)) {
      for (let i = 0; i < data.techLandmarks.length; i++) {
        const row = data.techLandmarks[i];
        const lm = this.techLandmarks.find((item) => item.id === row[0]);
        if (lm) {
          lm.owner = row[1];
          lm.captureTeam = row[2];
          lm.captureProgress = row[3];
        }
      }
    }
    if (Array.isArray(data.maglevTrain)) {
      const t = data.maglevTrain;
      this.maglev.train.prevX = this.maglev.train.x;
      this.maglev.train.prevZ = this.maglev.train.z;
      this.maglev.train.x = t[0];
      this.maglev.train.y = t[1];
      this.maglev.train.z = t[2];
      this.maglev.train.yaw = t[3];
      this.maglev.train.state = t[4];
      this.maglev.train.hp = t[5];
      this.maglev.train.cargoRemaining = t[6];
      const fx = Math.sin(t[3]);
      const fz = Math.cos(t[3]);
      this.maglev.train.cars = [
        { x: t[0] - fx * 4.8, z: t[2] - fz * 4.8, yaw: t[3] },
        { x: t[0] - fx * 9.6, z: t[2] - fz * 9.6, yaw: t[3] },
      ];
    }
    if (Array.isArray(data.waystations)) {
      for (let i = 0; i < data.waystations.length; i++) {
        const row = data.waystations[i];
        const ws = this.maglev.waystations.find((item) => item.id === row[0]);
        if (ws) {
          ws.owner = row[1];
          ws.captureTeam = row[2];
          ws.captureProgress = row[3];
        }
      }
    }
    let graphDirty = false;
    // Chokes first, then bridges, as in restore().
    if (Array.isArray(data.chokes)) {
      for (let i = 0; i < data.chokes.length; i++) {
        const row = data.chokes[i];
        const c = this.collapsibleChokes.find((item) => item.id === row[0]);
        if (c) {
          const prevState = c.state;
          c.state = row[1];
          c.hp = row[2];
          c.debrisHp = row[3];
          if (row[4]) c.kind = row[4];
          if (prevState !== c.state) {
            this._setChokeWalkability(c, c.state === 'collapsed');
            graphDirty = true;
          }
        }
      }
    }
    if (Array.isArray(data.bridges)) {
      if (data.bridges.length === 0 && this.sim?.mutators?.bridges === false && this.bridges.length > 0) {
        for (let i = 0; i < this.bridges.length; i++) {
          this._setBridgeWalkability(this.bridges[i], true);
        }
        this.bridges.length = 0;
        graphDirty = true;
      }
      for (let i = 0; i < data.bridges.length; i++) {
        const row = data.bridges[i];
        const b = this.bridges.find((item) => item.id === row[0]);
        if (b) {
          const prevState = b.state;
          b.state = row[1];
          b.hp = row[2];
          b.holoTeam = row[3];
          if (row[4]) b.kind = row[4];
          b.holoActive = b.state === 'holo';
          if (prevState !== b.state) {
            this._setBridgeWalkability(b, b.state !== 'destroyed');
            graphDirty = true;
          }
        }
      }
    }
    if (Array.isArray(data.holoBridgeTimers)) {
      for (let i = 0; i < data.holoBridgeTimers.length; i++) {
        const [bid, timer] = data.holoBridgeTimers[i];
        const b = this.bridges.find((item) => item.id === bid);
        if (b) b.holoTimer = timer;
      }
    }
    if (Array.isArray(data.garrisons)) {
      for (let i = 0; i < data.garrisons.length; i++) {
        const row = data.garrisons[i];
        const g = this.garrisons.find((item) => item.id === row[0]);
        if (g) {
          g.owner = row[1];
          g.hp = row[2];
          g.occupantCount = row[3];
          g.destroyed = Boolean(row[4]);
          g.turretYaw = row[5];
        }
      }
    }
    if (Array.isArray(data.sacredSites)) {
      for (let i = 0; i < data.sacredSites.length; i++) {
        const row = data.sacredSites[i];
        const s = this.sacredSites.find((item) => item.id === row[0]);
        if (s) {
          s.owner = row[1];
          s.captureTeam = row[2];
          s.captureProgress = row[3];
        }
      }
    }
    if (Array.isArray(data.sacredVictory)) {
      if (data.sacredVictory[0]) {
        this.sacredVictory.active = true;
        this.sacredVictory.team = data.sacredVictory[1];
        this.sacredVictory.alliance = data.sacredVictory[2];
        this.sacredVictory.timeLeft = data.sacredVictory[3];
      } else {
        this.sacredVictory.active = false;
        this.sacredVictory.timeLeft = this.sacredVictory.duration;
      }
    }
    if (graphDirty) {
      this._reblockClosedCrossings();
      this._syncWorldGraphCrossingStates();
    }
    this._netVer++;
    return true;
  }
}
